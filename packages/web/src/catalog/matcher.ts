import {
  isCatalogMatchError,
  MAX_CATALOG_QUERIES,
  neededCatalogQuery,
  type CatalogEntry,
  type CatalogMatchResponse,
  type CatalogQuery,
  type Id,
  type Item,
  type State,
} from "@sortpile/core";
import { SessionEndedError } from "../access/access.ts";
import { Pause, TooManyRequestsError } from "../rateLimit.ts";
import { catalogQueryKey, neededQueryKey } from "./items.ts";

/** Most `POST /api/catalog/match` requests under way at once. */
export const MAX_PARALLEL_CATALOG_REQUESTS = 1;

/** How long a query waits before it is asked again, after a `retryLater` answer or a failed request (SPEC §12.2). */
export const CATALOG_RETRY_DELAY_MS = 30_000;
/** How many times a query is asked again after that, in one session (SPEC §12.2). */
export const MAX_CATALOG_RETRIES = 3;

export interface CatalogMatcherOptions {
  /** How long a query waits before it is asked again. */
  readonly retryDelayMs?: number;
  /** Most times a query is asked again. */
  readonly maxRetries?: number;
  /** Most queries in one request. */
  readonly batchSize?: number;
  /** Most requests under way at once. */
  readonly maxParallel?: number;
}

export interface CatalogMatcherDeps {
  /** The current data, read when a pass starts. */
  readonly state: () => State;
  /** Asks the server; rejects when the request fails as a whole. */
  readonly fetch: (
    queries: readonly CatalogQuery[],
  ) => Promise<CatalogMatchResponse>;
  /** Keeps the entries found, keyed by `catalogQueryKey`. */
  readonly store: (entries: ReadonlyMap<string, CatalogEntry>) => void;
  /**
   * Called when the set of waiting queries may have changed: after a pass is queued, after a request
   * settles, when a retry is queued again, and when the matcher stops.
   */
  readonly onchange?: () => void;
}

/**
 * Looks up the catalog entries Items lack (§5.5.4, F4), as `PreviewLoader` fetches previews: in batches,
 * with a cap on requests under way, and never retrying in a loop. Each query is answered at most once a
 * session:
 *
 * - an entry found is kept for the session, so an Item that asks the same thing later (another Source's,
 *   or one an undo or redo brought back) gets it without a request;
 * - `null` (no exact match) and an error answer are not asked again this session;
 * - a query marked `retryLater` is asked again straight away, but only while each request brings
 *   something; when one brought nothing, and when a request fails as a whole, its queries are asked again
 *   after a pause, up to a few times (§12.2). After the last try, they are left to the next pass;
 * - a request the server refused because this person made too many (§12.8) isn't a failure: it is sent
 *   again once the wait it asked for is over, and nothing is sent before;
 * - a request refused because the session has ended (§7.10) stops the matcher: nothing failed, and
 *   nothing more is asked until the page is loaded again.
 *
 * A pass runs when the app opens, after an operation adds or changes Items, and after a Source refresh.
 */
export class CatalogMatcher {
  readonly #deps: CatalogMatcherDeps;
  readonly #batchSize: number;
  readonly #maxParallel: number;
  readonly #retryDelayMs: number;
  readonly #maxRetries: number;
  /** Times each query has been asked again after a pause, by key. */
  readonly #retries = new Map<string, number>();
  /** Timers of the batches waiting to be asked again. */
  readonly #retryTimers = new Set<ReturnType<typeof setTimeout>>();

  /** Queries waiting for a request, in order, by key. */
  #queue: { key: string; query: CatalogQuery }[] = [];
  /** Keys queued or in a request now. */
  readonly #pending = new Set<string>();
  /** Keys answered this session: with the entry found, or `null` for no match or an error. */
  readonly #answered = new Map<string, CatalogEntry | null>();
  #running = 0;
  #stopped = false;
  readonly #pause = new Pause(() => this.#pump());
  #idle: (() => void)[] = [];

  constructor(deps: CatalogMatcherDeps, options: CatalogMatcherOptions = {}) {
    this.#deps = deps;
    this.#batchSize = options.batchSize ?? MAX_CATALOG_QUERIES;
    this.#maxParallel = options.maxParallel ?? MAX_PARALLEL_CATALOG_REQUESTS;
    this.#retryDelayMs = options.retryDelayMs ?? CATALOG_RETRY_DELAY_MS;
    this.#maxRetries = options.maxRetries ?? MAX_CATALOG_RETRIES;
  }

  /**
   * Starts looking up the entries that the given Items, or all Items, need. Resolves once no request is
   * under way or waiting, this pass's and any other's.
   */
  load(itemIds?: Iterable<Id>): Promise<void> {
    const { items } = this.#deps.state();
    const known = new Map<string, CatalogEntry>();
    for (const id of itemIds ?? Object.keys(items)) {
      const item = items[id];
      if (item === undefined) continue;
      const query = neededCatalogQuery(item);
      if (query === undefined) continue;
      const key = catalogQueryKey(query);
      const answer = this.#answered.get(key);
      if (answer !== undefined) {
        if (answer !== null) known.set(key, answer);
        continue;
      }
      if (this.#stopped || this.#pending.has(key)) continue;
      this.#pending.add(key);
      this.#queue.push({ key, query });
    }
    if (known.size > 0) this.#deps.store(known);
    this.#pump();
    this.#deps.onchange?.();
    return this.#whenIdle();
  }

  /** Asks for nothing more, as long as this matcher lives: what waits is dropped, unanswered. */
  stop(): void {
    this.#stopped = true;
    this.#queue = [];
    this.#pending.clear();
    for (const timer of this.#retryTimers) clearTimeout(timer);
    this.#retryTimers.clear();
    this.#retries.clear();
    this.#deps.onchange?.();
    this.#settleIdle();
  }

  /**
   * Asks the batch again after the pause, if each query has tries left; returns the queries that have none.
   * The queries stay pending meanwhile, so they aren't queued twice.
   */
  #retryLater(
    batch: readonly { key: string; query: CatalogQuery }[],
  ): { key: string; query: CatalogQuery }[] {
    const again: { key: string; query: CatalogQuery }[] = [];
    const spent: { key: string; query: CatalogQuery }[] = [];
    for (const queued of batch) {
      const tries = this.#retries.get(queued.key) ?? 0;
      if (tries < this.#maxRetries) {
        this.#retries.set(queued.key, tries + 1);
        again.push(queued);
      } else {
        this.#retries.delete(queued.key);
        spent.push(queued);
      }
    }
    if (again.length > 0) {
      const timer = setTimeout(() => {
        this.#retryTimers.delete(timer);
        if (this.#stopped) return;
        this.#queue.push(...again);
        this.#pump();
        this.#deps.onchange?.();
      }, this.#retryDelayMs);
      this.#retryTimers.add(timer);
    }
    return spent;
  }

  /**
   * Whether the Item's catalog query is queued, in a request now, or waiting to be asked again (§12.2).
   * An answered one, one whose last try is spent, and every one after `stop()` isn't waiting.
   */
  isWaiting(item: Item): boolean {
    const key = neededQueryKey(item);
    return key !== undefined && this.#pending.has(key);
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

  async #request(
    batch: readonly { key: string; query: CatalogQuery }[],
  ): Promise<void> {
    let matches: CatalogMatchResponse["matches"];
    try {
      ({ matches } = await this.#deps.fetch(batch.map((q) => q.query)));
    } catch (error) {
      if (error instanceof SessionEndedError) {
        this.stop();
        return;
      }
      // Stopped meanwhile by another request: put back, the batch would wait for ever.
      if (this.#stopped) return;
      if (error instanceof TooManyRequestsError) {
        this.#queue.unshift(...batch);
        this.#pause.start(error.waitMs);
        return;
      }
      // Asked again after a pause (§12.2); once the tries are spent, left to the next pass, as a
      // `retryLater` query is: when the app next opens or the Item changes.
      console.warn("sortpile could not look up catalog entries.", error);
      for (const { key } of this.#retryLater(batch)) this.#pending.delete(key);
      return;
    }
    const found = new Map<string, CatalogEntry>();
    const later: { key: string; query: CatalogQuery }[] = [];
    let answered = 0;
    batch.forEach((queued, index) => {
      const match = matches[index];
      if (
        match !== undefined &&
        match !== null &&
        isCatalogMatchError(match) &&
        match.retryLater === true
      ) {
        later.push(queued);
        return;
      }
      const entry =
        match === undefined || match === null || isCatalogMatchError(match)
          ? null
          : match;
      this.#answered.set(queued.key, entry);
      this.#retries.delete(queued.key);
      if (entry !== null) found.set(queued.key, entry);
      this.#pending.delete(queued.key);
      answered++;
    });
    if (found.size > 0) this.#deps.store(found);
    if (later.length === 0 || this.#stopped) return;
    if (answered > 0) {
      // Still pending: asked again ahead of the queries that haven't been asked yet.
      this.#queue.unshift(...later);
    } else {
      for (const { key } of this.#retryLater(later)) this.#pending.delete(key);
    }
  }
}
