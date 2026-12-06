// The shared metadata cache (SPEC §12.3, ADR 0002). It holds previews only, never user data.
import { mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { DatabaseSync } from "node:sqlite";

/** How long a successful preview stays fresh: 7 days. */
export const FRESH_MS = 7 * 24 * 60 * 60 * 1000;
/** How long a failure is remembered, so a broken URL isn't fetched on every request: 1 day. */
export const FAILURE_FRESH_MS = 24 * 60 * 60 * 1000;
/** The cache file, git-ignored. */
export const DEFAULT_CACHE_PATH = "data/cache.db";

export type CacheEntry<P> =
  | { readonly ok: true; readonly preview: P }
  | { readonly ok: false; readonly error: string };

export interface CacheOptions {
  /** A file path, or ":memory:" for tests. */
  readonly path?: string;
  readonly now?: () => number;
  readonly freshMs?: number;
  readonly failureFreshMs?: number;
}

export class MetadataCache<P = unknown> {
  readonly #db: DatabaseSync;
  readonly #now: () => number;
  readonly #freshMs: number;
  readonly #failureFreshMs: number;
  readonly #inFlight = new Map<string, Promise<CacheEntry<P>>>();

  constructor(options: CacheOptions = {}) {
    const path = options.path ?? DEFAULT_CACHE_PATH;
    if (path !== ":memory:") mkdirSync(dirname(path), { recursive: true });
    this.#db = new DatabaseSync(path);
    this.#db.exec(
      `CREATE TABLE IF NOT EXISTS metadata (
         key TEXT PRIMARY KEY,
         preview TEXT NOT NULL,
         fetched_at INTEGER NOT NULL,
         status TEXT NOT NULL CHECK (status IN ('ok', 'error'))
       )`,
    );
    this.#now = options.now ?? Date.now;
    this.#freshMs = options.freshMs ?? FRESH_MS;
    this.#failureFreshMs = options.failureFreshMs ?? FAILURE_FRESH_MS;
  }

  /** The entry for `key`, or undefined when it is missing or stale. */
  get(key: string): CacheEntry<P> | undefined {
    const row = this.#db
      .prepare("SELECT preview, fetched_at, status FROM metadata WHERE key = ?")
      .get(key) as
      { preview: string; fetched_at: number; status: string } | undefined;
    if (row === undefined) return undefined;
    const ok = row.status === "ok";
    if (
      this.#now() - row.fetched_at >=
      (ok ? this.#freshMs : this.#failureFreshMs)
    ) {
      return undefined;
    }
    const value: unknown = JSON.parse(row.preview);
    return ok ? { ok, preview: value as P } : { ok, error: value as string };
  }

  put(key: string, entry: CacheEntry<P>): void {
    const ok = entry.ok;
    this.#db
      .prepare(
        "INSERT OR REPLACE INTO metadata (key, preview, fetched_at, status) VALUES (?, ?, ?, ?)",
      )
      .run(
        key,
        JSON.stringify(ok ? entry.preview : entry.error),
        this.#now(),
        ok ? "ok" : "error",
      );
  }

  /**
   * The fresh entry for `key`, or the result of `fetch`, which is cached.
   * Concurrent calls for the same key share one `fetch`. A `fetch` that throws is cached as a failure.
   */
  getOrFetch(key: string, fetch: () => Promise<P>): Promise<CacheEntry<P>> {
    const cached = this.get(key);
    if (cached !== undefined) return Promise.resolve(cached);
    const pending = this.#inFlight.get(key);
    if (pending !== undefined) return pending;
    const request = (async (): Promise<CacheEntry<P>> => {
      let entry: CacheEntry<P>;
      try {
        entry = { ok: true, preview: await fetch() };
      } catch (error) {
        entry = {
          ok: false,
          error: error instanceof Error ? error.message : String(error),
        };
      }
      this.put(key, entry);
      return entry;
    })().finally(() => this.#inFlight.delete(key));
    this.#inFlight.set(key, request);
    return request;
  }

  close(): void {
    this.#db.close();
  }
}
