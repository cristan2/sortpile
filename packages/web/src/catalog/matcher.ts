import {
  entryOfCatalogQuery,
  isCatalogMatchError,
  MAX_CATALOG_QUERIES,
  neededCatalogQuery,
  type CatalogEntry,
  type CatalogMatch,
  type CatalogMatchResponse,
  type CatalogQuery,
  type Id,
  type Item,
  type State,
} from "@sortpile/core";
import { BatchAsker, type BatchAskerOptions } from "./batchAsker.ts";
import { catalogQueryKey, neededQueryKey } from "./items.ts";

/** Most `POST /api/catalog/match` requests under way at once. */
export const MAX_PARALLEL_CATALOG_REQUESTS = 1;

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
 * Looks up the catalog entries Items lack (§5.5.4, F4), in batches and with the retries of `BatchAsker`.
 * Each query is answered at most once a session:
 *
 * - an entry found is kept for the session, so an Item that asks the same thing later (another Source's,
 *   or one an undo or redo brought back) gets it without a request;
 * - an entry the query names by itself (an Open Library work's) is given without a request;
 * - `null` (no exact match) and an error answer are not asked again this session;
 * - a query whose tries are spent is left to the next pass.
 *
 * A pass runs when the app opens, after an operation adds or changes Items, and after a Source refresh.
 */
export class CatalogMatcher {
  readonly #deps: CatalogMatcherDeps;
  readonly #asker: BatchAsker<CatalogQuery, CatalogMatch>;
  /** Keys answered this session: with the entry found, or `null` for no match or an error. */
  readonly #answered = new Map<string, CatalogEntry | null>();

  constructor(deps: CatalogMatcherDeps, options: BatchAskerOptions = {}) {
    this.#deps = deps;
    this.#asker = new BatchAsker(
      {
        fetch: async (queries) => (await deps.fetch(queries)).matches,
        isLater: (match) =>
          isCatalogMatchError(match) && match.retryLater === true,
        settle: (matches) => this.#settle(matches),
        what: "catalog entries",
        onchange: deps.onchange,
      },
      {
        ...options,
        batchSize: options.batchSize ?? MAX_CATALOG_QUERIES,
        maxParallel: options.maxParallel ?? MAX_PARALLEL_CATALOG_REQUESTS,
      },
    );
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
      const answer = entryOfCatalogQuery(query) ?? this.#answered.get(key);
      if (answer === undefined) this.#asker.add(key, query);
      else if (answer !== null) known.set(key, answer);
    }
    if (known.size > 0) this.#deps.store(known);
    this.#asker.pump();
    this.#deps.onchange?.();
    return this.#asker.whenIdle();
  }

  /** Asks for nothing more, as long as this matcher lives: what waits is dropped, unanswered. */
  stop(): void {
    this.#asker.stop();
  }

  /** Whether the Item's catalog query still has an answer to wait for (§12.2). */
  isWaiting(item: Item): boolean {
    const key = neededQueryKey(item);
    return key !== undefined && this.#asker.isWaiting(key);
  }

  #settle(matches: ReadonlyMap<string, CatalogMatch | undefined>): void {
    const found = new Map<string, CatalogEntry>();
    for (const [key, match] of matches) {
      const entry =
        match === undefined || match === null || isCatalogMatchError(match)
          ? null
          : match;
      this.#answered.set(key, entry);
      if (entry !== null) found.set(key, entry);
    }
    if (found.size > 0) this.#deps.store(found);
  }
}
