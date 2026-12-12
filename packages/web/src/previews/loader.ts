import {
  isPreviewError,
  MAX_PREVIEW_URLS,
  metadataUrl,
  PREVIEW_MAX_AGE_MS,
  type FetchedPreview,
  type Id,
  type Item,
  type PreviewsResponse,
  type State,
} from "@sortpile/core";
import { needsPreview } from "./items.ts";

/** What the "no preview" mark says when the server left a URL out of its answer. */
const MISSING_ANSWER = "The server gave no answer for this page.";

/** Most `POST /api/previews` requests under way at once. */
export const MAX_PARALLEL_PREVIEW_REQUESTS = 2;

export interface PreviewLoaderOptions {
  /** Most URLs in one request. */
  readonly batchSize?: number;
  /** Most requests under way at once. */
  readonly maxParallel?: number;
  /** How old a preview may get before it is asked for again. */
  readonly maxAge?: number;
  readonly now?: () => number;
}

export interface PreviewLoaderDeps {
  /** The current data, read when a pass starts. */
  readonly state: () => State;
  /** Asks the server; rejects when the request fails as a whole. */
  readonly fetch: (urls: readonly string[]) => Promise<PreviewsResponse>;
  /** Keeps what a request brought, keyed by Metadata URL. */
  readonly store: (previews: ReadonlyMap<string, FetchedPreview>) => void;
  /** Called when the set of waiting URLs may have changed: after a pass is queued and after a request settles. */
  readonly onchange?: () => void;
}

/**
 * Fetches the previews Items lack (§5.1, §5.3, T8): those with none yet, or one older than the server's
 * cache age (§12.3). It asks the server in batches, with a cap on requests under way, and never retries
 * in a loop:
 *
 * - a URL the server answered with an error isn't asked again this session: the Item keeps its URL face;
 * - a URL marked `retryLater` (the server fetches only so many new URLs per request) is asked again
 *   straight away, but only while each request brings something; a request that brought nothing leaves
 *   its URLs to the next pass;
 * - a request that failed as a whole leaves its URLs to the next pass too.
 *
 * A pass runs when the app opens, after an operation adds Items, and after a Source refresh.
 */
export class PreviewLoader {
  readonly #deps: PreviewLoaderDeps;
  readonly #batchSize: number;
  readonly #maxParallel: number;
  readonly #maxAge: number;
  readonly #now: () => number;

  /** URLs waiting for a request, in order. */
  #queue: string[] = [];
  /** URLs queued or in a request now. */
  readonly #pending = new Set<string>();
  /** URLs the server answered with an error, with its words, not asked again this session. */
  readonly #failed = new Map<string, string>();
  #running = 0;
  #idle: (() => void)[] = [];

  constructor(deps: PreviewLoaderDeps, options: PreviewLoaderOptions = {}) {
    this.#deps = deps;
    this.#batchSize = options.batchSize ?? MAX_PREVIEW_URLS;
    this.#maxParallel = options.maxParallel ?? MAX_PARALLEL_PREVIEW_REQUESTS;
    this.#maxAge = options.maxAge ?? PREVIEW_MAX_AGE_MS;
    this.#now = options.now ?? Date.now;
  }

  /**
   * Starts fetching the previews that the given Items, or all Items, need. Resolves once no request is
   * under way or waiting, this pass's and any other's.
   */
  load(itemIds?: Iterable<Id>): Promise<void> {
    const { items } = this.#deps.state();
    const now = this.#now();
    const ids = itemIds ?? Object.keys(items);
    for (const id of ids) {
      const item = items[id];
      if (item === undefined || !needsPreview(item, now, this.#maxAge))
        continue;
      const url = metadataUrl(item)!;
      if (this.#pending.has(url) || this.#failed.has(url)) continue;
      this.#pending.add(url);
      this.#queue.push(url);
    }
    this.#pump();
    this.#deps.onchange?.();
    return this.#whenIdle();
  }

  /** The URLs the server answered with an error this session, with the error: a snapshot, for the "no preview" mark (§5.4). */
  failures(): ReadonlyMap<string, string> {
    return new Map(this.#failed);
  }

  /** How many URLs failed: it only grows, so a change shows in it. */
  get failureCount(): number {
    return this.#failed.size;
  }

  /** Whether the Item's Metadata URL is queued or in a request now. A failed or answered one isn't waiting. */
  isWaiting(item: Item): boolean {
    const url = metadataUrl(item);
    return url !== undefined && this.#pending.has(url);
  }

  #whenIdle(): Promise<void> {
    if (this.#running === 0 && this.#queue.length === 0)
      return Promise.resolve();
    return new Promise((resolve) => this.#idle.push(resolve));
  }

  #pump(): void {
    while (this.#running < this.#maxParallel && this.#queue.length > 0) {
      const batch = this.#queue.splice(0, this.#batchSize);
      this.#running++;
      void this.#request(batch).finally(() => {
        this.#running--;
        this.#deps.onchange?.();
        this.#pump();
        if (this.#running === 0 && this.#queue.length === 0) {
          const waiting = this.#idle;
          this.#idle = [];
          for (const resolve of waiting) resolve();
        }
      });
    }
  }

  async #request(batch: readonly string[]): Promise<void> {
    let previews: PreviewsResponse["previews"];
    try {
      ({ previews } = await this.#deps.fetch(batch));
    } catch (error) {
      console.warn("sortpile could not fetch previews.", error);
      for (const url of batch) this.#pending.delete(url);
      return;
    }
    const fetched = new Map<string, FetchedPreview>();
    const later: string[] = [];
    let answered = 0;
    for (const url of batch) {
      const result = Object.hasOwn(previews, url) ? previews[url] : undefined;
      if (
        result !== undefined &&
        isPreviewError(result) &&
        result.retryLater === true
      ) {
        later.push(url);
        continue;
      }
      if (result !== undefined && !isPreviewError(result)) {
        fetched.set(url, result);
      } else {
        // An error, or a URL the response left out.
        this.#failed.set(
          url,
          result !== undefined && isPreviewError(result)
            ? result.error
            : MISSING_ANSWER,
        );
      }
      this.#pending.delete(url);
      answered++;
    }
    if (fetched.size > 0) this.#deps.store(fetched);
    if (later.length === 0) return;
    if (answered > 0) {
      // Still pending: asked again ahead of the URLs that haven't been asked yet.
      this.#queue.unshift(...later);
    } else {
      for (const url of later) this.#pending.delete(url);
    }
  }
}
