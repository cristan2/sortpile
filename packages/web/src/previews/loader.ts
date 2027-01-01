import {
  isPreviewError,
  MAX_PREVIEW_URLS,
  metadataUrl,
  PREVIEW_MAX_AGE_MS,
  PRICE_MAX_AGE_MS,
  pricesIncluded,
  type FetchedPreview,
  type Id,
  type Item,
  type PreviewsResponse,
  type State,
} from "@sortpile/core";
import { SessionEndedError } from "../access/access.ts";
import { Pause, TooManyRequestsError } from "../rateLimit.ts";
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
  /** How old a fetched Price may get before it is asked for again (§5.7.6). */
  readonly priceMaxAge?: number;
  readonly now?: () => number;
}

export interface PreviewLoaderDeps {
  /** The current data, read when a pass starts. */
  readonly state: () => State;
  /** Asks the server for the Store country's Prices; rejects when the request fails as a whole. */
  readonly fetch: (
    urls: readonly string[],
    country: string,
  ) => Promise<PreviewsResponse>;
  /** The Store country to ask for, read when a pass starts and when a request is sent (§5.7.3). */
  readonly country: () => string;
  /** Keeps what a request brought, keyed by Metadata URL. */
  readonly store: (previews: ReadonlyMap<string, FetchedPreview>) => void;
  /** Called when the set of waiting URLs may have changed: after a pass is queued and after a request settles. */
  readonly onchange?: () => void;
}

/**
 * Fetches the previews Items lack (§5.1, §5.3, T8): those with none yet, or one older than the server's
 * cache age or from before a store fact or a film's runtime was kept (§12.3), and, for an Item whose Prices
 * are included, a Price older than the price age or fetched for another Store country (§5.7.6). A failed
 * fetch leaves the Item its old preview and Price. It asks the server in batches, with a cap on requests under way, and
 * never retries in a loop:
 *
 * - a URL the server answered with an error isn't asked again this session: the Item keeps its URL face;
 * - a URL marked `retryLater` (the server fetches only so many new URLs per request) is asked again
 *   straight away, but only while each request brings something; a request that brought nothing leaves
 *   its URLs to the next pass;
 * - a request the server refused because this person made too many (§12.8) is sent again once the wait
 *   it asked for is over, and nothing is sent before;
 * - a request refused because the session has ended (§7.10) stops the loader: nothing failed, and
 *   nothing more is asked until the page is loaded again;
 * - a request that failed as a whole for any other reason leaves its URLs to the next pass too.
 *
 * A pass runs when the app opens, after an operation adds Items, and after a Source refresh.
 */
export class PreviewLoader {
  readonly #deps: PreviewLoaderDeps;
  readonly #batchSize: number;
  readonly #maxParallel: number;
  readonly #maxAge: number;
  readonly #priceMaxAge: number;
  readonly #now: () => number;

  /** URLs waiting for a request, in order. */
  #queue: string[] = [];
  /** URLs queued or in a request now. */
  readonly #pending = new Set<string>();
  /** URLs the server answered with an error, with its words, not asked again this session. */
  readonly #failed = new Map<string, string>();
  #running = 0;
  #stopped = false;
  readonly #pause = new Pause(() => this.#pump());
  #idle: (() => void)[] = [];

  constructor(deps: PreviewLoaderDeps, options: PreviewLoaderOptions = {}) {
    this.#deps = deps;
    this.#batchSize = options.batchSize ?? MAX_PREVIEW_URLS;
    this.#maxParallel = options.maxParallel ?? MAX_PARALLEL_PREVIEW_REQUESTS;
    this.#maxAge = options.maxAge ?? PREVIEW_MAX_AGE_MS;
    this.#priceMaxAge = options.priceMaxAge ?? PRICE_MAX_AGE_MS;
    this.#now = options.now ?? Date.now;
  }

  /**
   * Starts fetching the previews that the given Items, or all Items, need. Resolves once no request is
   * under way or waiting, this pass's and any other's.
   */
  load(itemIds?: Iterable<Id>): Promise<void> {
    const { items, sources } = this.#deps.state();
    const now = this.#now();
    const country = this.#deps.country();
    const ids = itemIds ?? Object.keys(items);
    for (const id of this.#stopped ? [] : ids) {
      const item = items[id];
      if (
        item === undefined ||
        !needsPreview(item, now, this.#maxAge, {
          included: pricesIncluded(item, sources),
          country,
          maxAge: this.#priceMaxAge,
        })
      )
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

  /** Asks for nothing more, as long as this loader lives: what waits is dropped, with no failure kept. */
  stop(): void {
    this.#stopped = true;
    this.#queue = [];
    this.#pending.clear();
    this.#deps.onchange?.();
    this.#settleIdle();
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
    if (this.#stopped || this.#pause.active) return;
    while (this.#running < this.#maxParallel && this.#queue.length > 0) {
      const batch = this.#queue.splice(0, this.#batchSize);
      this.#running++;
      void this.#request(batch).finally(() => {
        this.#running--;
        this.#deps.onchange?.();
        this.#pump();
        this.#settleIdle();
      });
    }
  }

  #settleIdle(): void {
    if (this.#running > 0 || this.#queue.length > 0) return;
    const waiting = this.#idle;
    this.#idle = [];
    for (const resolve of waiting) resolve();
  }

  async #request(batch: readonly string[]): Promise<void> {
    let previews: PreviewsResponse["previews"];
    try {
      ({ previews } = await this.#deps.fetch(batch, this.#deps.country()));
    } catch (error) {
      if (error instanceof SessionEndedError) {
        this.stop();
        return;
      }
      // Stopped meanwhile by another request: put back, the batch would wait for ever.
      if (this.#stopped) return;
      if (error instanceof TooManyRequestsError) {
        // Still pending, and nothing failed.
        this.#queue.unshift(...batch);
        this.#pause.start(error.waitMs);
        return;
      }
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
    if (later.length === 0 || this.#stopped) return;
    if (answered > 0) {
      // Still pending: asked again ahead of the URLs that haven't been asked yet.
      this.#queue.unshift(...later);
    } else {
      for (const url of later) this.#pending.delete(url);
    }
  }
}
