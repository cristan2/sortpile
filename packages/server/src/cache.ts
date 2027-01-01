// The shared metadata cache (SPEC §12.3, ADR 0002). It holds previews, catalog matches (`match:` keys),
// completion times (`times:` keys) and what Open Library's edition pages said (`edition:` keys), never user
// data.
import {
  BOOK_PREVIEW_MAX_AGE_MS,
  isOpenLibraryKey,
  lacksRuntime,
  lacksStoreFacts,
  PREVIEW_MAX_AGE_MS,
  PRICE_MAX_AGE_MS,
  type FetchedPreview,
} from "@sortpile/core";
import { mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { DatabaseSync, type StatementSync } from "node:sqlite";
import { currentRecorder } from "./inspect/recorder.ts";

/** How long a successful preview stays fresh: as long as the web app keeps one before asking again (§12.3). */
export const FRESH_MS = PREVIEW_MAX_AGE_MS;

/**
 * How long a preview whose Price couldn't be fetched stays fresh: not at all, so the next request asks
 * the store again. The provider's own queue and a 429's wait keep that within the store's limits.
 */
export const PRICE_FAILED_FRESH_MS = 0;

/**
 * How long a preview stays fresh: one with a Price only as long as its Price, 1 day *(default, §12.3)*,
 * since one fetch brings both. So does one answered for a Store country without a Price (a game not on
 * sale there yet, or an IsThereAnyDeal failure): the store may have a Price for it tomorrow. One from
 * before a store fact or a film's runtime was kept isn't fresh at all, so the next request brings it. A
 * book's, under an Open Library key, stays fresh far longer, 90 days *(default, §12.3)*. For the previews
 * cache's `freshMsOf`.
 */
export function previewFreshMs(preview: FetchedPreview, key: string): number {
  if (isOpenLibraryKey(key)) return BOOK_PREVIEW_MAX_AGE_MS;
  if (preview.priceFailed === true) return PRICE_FAILED_FRESH_MS;
  if (lacksStoreFacts(preview) || lacksRuntime(preview, key)) return 0;
  return preview.price === undefined && preview.country === undefined
    ? FRESH_MS
    : Math.min(FRESH_MS, PRICE_MAX_AGE_MS);
}
/** How long a failure is remembered, so a broken URL isn't fetched on every request: 1 day. */
export const FAILURE_FRESH_MS = 24 * 60 * 60 * 1000;
/** Most rows kept *(default, §12.3)*: past it, the rows fetched longest ago are deleted. */
export const MAX_CACHE_ROWS = 200_000;
/**
 * Most bytes the rows may take *(default, §12.3)*: past it, the oldest are deleted too. A long
 * URL or a page can make a row many times the usual size, so the cap on rows alone wouldn't keep the
 * file within the volume.
 */
export const MAX_CACHE_BYTES = 600 * 1024 * 1024;
/** Writes between two looks at the caps, which takes reading the whole index. */
export const WRITES_PER_TRIM = 500;
/**
 * Most rows one write deletes, so that it stays fast even when they are large. The writes after it go on,
 * a batch each, until the cache is back within its caps.
 */
export const TRIM_BATCH_ROWS = 100;
/** The cache file, git-ignored. */
export const DEFAULT_CACHE_PATH = "data/cache.db";

/**
 * Removes anything shaped like a query string. Steam's key travels in one, so an error that quotes
 * its request URL would otherwise carry the key into the database and into responses.
 */
function withoutQueryStrings(message: string): string {
  return message.replace(/\?[^\s"'<>]*=[^\s"'<>]*/g, "");
}

/**
 * A preview, or why there is none. `uncached` marks a failure that `getOrFetch` didn't store, because
 * its `load` threw an `UncachedError`.
 */
export type CacheEntry<P> =
  | { readonly ok: true; readonly preview: P }
  | { readonly ok: false; readonly error: string; readonly uncached?: true };

/** Thrown by a `load` that failed for a passing reason, such as a busy queue: it isn't cached. */
export class UncachedError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "UncachedError";
  }
}

export interface CacheOptions<P = unknown> {
  /** A file path, or ":memory:" for tests. */
  readonly path?: string;
  /** The clock in milliseconds, replaceable in tests. */
  readonly now?: () => number;
  readonly freshMs?: number;
  readonly failureFreshMs?: number;
  /** How long one successful value stays fresh, when it isn't `freshMs` for every value. */
  readonly freshMsOf?: (value: P, key: string) => number;
  readonly maxRows?: number;
  readonly maxBytes?: number;
  readonly writesPerTrim?: number;
  readonly trimBatchRows?: number;
}

/** A cache row as it is, fresh or stale: what an inspection shows (§16.2.1). */
export interface PeekedEntry<P> {
  readonly entry: CacheEntry<P>;
  readonly ageMs: number;
  /** Whether `get` would answer it. */
  readonly fresh: boolean;
}

/**
 * One row per key. `status` is `ok` or `error`, and `preview` holds the preview or the error message,
 * as JSON text either way.
 *
 * Error messages are stored and returned with their query strings removed. That is the only
 * redaction, so a provider must never put a secret anywhere else in a message it throws.
 *
 * The table holds at most `maxRows` rows and `maxBytes` bytes, give or take the writes since a look at
 * both. Several caches may be open on one file: each looks after its own writes, and counts the rows of
 * all.
 *
 * While an inspection runs (§16.2.1) the cache is bypassed: `get` finds nothing, `put` writes nothing,
 * and `getOrFetch` neither shares another request's `load` nor lets another share its own.
 */
export class MetadataCache<P = unknown> {
  readonly #db: DatabaseSync;
  readonly #select: StatementSync;
  readonly #upsert: StatementSync;
  readonly #trim: StatementSync;
  readonly #now: () => number;
  readonly #freshMs: number;
  readonly #failureFreshMs: number;
  /** Typed for any value, so that a cache's type stays covariant in `P`, as the tests' casts rely on. */
  readonly #freshMsOf: ((value: unknown, key: string) => number) | undefined;
  readonly #maxRows: number;
  readonly #maxBytes: number;
  readonly #writesPerTrim: number;
  readonly #trimBatchRows: number;
  /** Writes left until the next trim. The first write trims, as the server may stop before many more. */
  #writesToTrim = 1;
  readonly #inFlight = new Map<string, Promise<CacheEntry<P>>>();

  constructor(options: CacheOptions<P> = {}) {
    const path = options.path ?? DEFAULT_CACHE_PATH;
    if (path !== ":memory:") mkdirSync(dirname(path), { recursive: true });
    this.#db = new DatabaseSync(path);
    this.#db.exec(
      `CREATE TABLE IF NOT EXISTS metadata (
         key TEXT PRIMARY KEY,
         preview TEXT NOT NULL,
         fetched_at INTEGER NOT NULL,
         status TEXT NOT NULL CHECK (status IN ('ok', 'error'))
       );
       CREATE INDEX IF NOT EXISTS metadata_fetched_at ON metadata (fetched_at)`,
    );
    this.#select = this.#db.prepare(
      "SELECT preview, fetched_at, status FROM metadata WHERE key = ?",
    );
    this.#upsert = this.#db.prepare(
      "INSERT OR REPLACE INTO metadata (key, preview, fetched_at, status) VALUES (?, ?, ?, ?)",
    );
    // The excess is counted in the statement itself, so no other cache on the file deletes it twice.
    // Over the cap in bytes it deletes a whole batch. Free pages don't count: new rows will use them.
    this.#trim = this.#db.prepare(
      `DELETE FROM metadata WHERE rowid IN (
         SELECT rowid FROM metadata ORDER BY fetched_at, rowid
         LIMIT CASE
           WHEN (SELECT (page_count - freelist_count) * page_size
                 FROM pragma_page_count, pragma_freelist_count, pragma_page_size) > :maxBytes
           THEN :batch
           ELSE max(0, min(:batch, (SELECT count(*) FROM metadata) - :maxRows))
         END
       )`,
    );
    this.#maxRows = options.maxRows ?? MAX_CACHE_ROWS;
    this.#maxBytes = options.maxBytes ?? MAX_CACHE_BYTES;
    this.#writesPerTrim = options.writesPerTrim ?? WRITES_PER_TRIM;
    this.#trimBatchRows = options.trimBatchRows ?? TRIM_BATCH_ROWS;
    this.#now = options.now ?? Date.now;
    this.#freshMs = options.freshMs ?? FRESH_MS;
    this.#failureFreshMs = options.failureFreshMs ?? FAILURE_FRESH_MS;
    this.#freshMsOf = options.freshMsOf as
      ((value: unknown, key: string) => number) | undefined;
  }

  /** The entry for `key`, or undefined when it is missing or stale, or an inspection runs. */
  get(key: string): CacheEntry<P> | undefined {
    if (currentRecorder() !== undefined) return undefined;
    const peeked = this.peek(key);
    return peeked?.fresh === true ? peeked.entry : undefined;
  }

  /** The row for `key`, stale or not, with its age. Undefined when there is none. */
  peek(key: string): PeekedEntry<P> | undefined {
    const row = this.#select.get(key) as
      { preview: string; fetched_at: number; status: string } | undefined;
    if (row === undefined) return undefined;
    const ok = row.status === "ok";
    const value: unknown = JSON.parse(row.preview);
    const freshMs = !ok
      ? this.#failureFreshMs
      : this.#freshMsOf === undefined
        ? this.#freshMs
        : this.#freshMsOf(value, key);
    const ageMs = this.#now() - row.fetched_at;
    return {
      entry: ok ? { ok, preview: value as P } : { ok, error: value as string },
      ageMs,
      fresh: ageMs < freshMs,
    };
  }

  /** Writes `entry` for `key`, unless an inspection runs. */
  put(key: string, entry: CacheEntry<P>): void {
    if (currentRecorder() !== undefined) return;
    const ok = entry.ok;
    this.#upsert.run(
      key,
      JSON.stringify(ok ? entry.preview : withoutQueryStrings(entry.error)),
      this.#now(),
      ok ? "ok" : "error",
    );
    if (--this.#writesToTrim <= 0) this.#trimOldest();
  }

  /** Deletes a batch of the rows over either cap, oldest first. After a full batch, the next write goes on. */
  #trimOldest(): void {
    const { changes } = this.#trim.run({
      batch: this.#trimBatchRows,
      maxRows: this.#maxRows,
      maxBytes: this.#maxBytes,
    });
    this.#writesToTrim =
      Number(changes) < this.#trimBatchRows ? this.#writesPerTrim : 1;
  }

  /**
   * The fresh entry for `key`, or the result of `load`, which is cached.
   * Concurrent calls for the same key share one `load`. A `load` that throws is cached as a failure,
   * so providers need not repeat any of this.
   *
   * A `load` that throws an `UncachedError` fails this call and those sharing it, and isn't cached.
   *
   * `load` is called before `getOrFetch` returns, or not at all. The previews endpoint relies on this to
   * learn which keys it must fetch.
   */
  getOrFetch(key: string, load: () => Promise<P>): Promise<CacheEntry<P>> {
    // An inspection loads afresh, alone, and writes nothing (`put` is off).
    if (currentRecorder() !== undefined) return this.#settle(key, load);
    const cached = this.get(key);
    if (cached !== undefined) return Promise.resolve(cached);
    const pending = this.#inFlight.get(key);
    if (pending !== undefined) return pending;
    const request = this.#settle(key, load).finally(() =>
      this.#inFlight.delete(key),
    );
    this.#inFlight.set(key, request);
    return request;
  }

  /** Calls `load` at once, and caches what it gives, a failure included, unless it is an `UncachedError`. */
  async #settle(key: string, load: () => Promise<P>): Promise<CacheEntry<P>> {
    let entry: CacheEntry<P>;
    try {
      entry = { ok: true, preview: await load() };
    } catch (error) {
      if (error instanceof UncachedError) {
        return {
          ok: false,
          error: withoutQueryStrings(error.message),
          uncached: true,
        };
      }
      const message = error instanceof Error ? error.message : String(error);
      entry = { ok: false, error: withoutQueryStrings(message) };
    }
    this.put(key, entry);
    return entry;
  }

  close(): void {
    this.#db.close();
  }
}
