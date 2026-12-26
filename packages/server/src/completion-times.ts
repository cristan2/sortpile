// `POST /api/catalog/completion-times` (SPEC §5.8, §12.2): how long IGDB's games take to complete, from the
// metadata cache or from IGDB's `game_time_to_beats`, by game id.
import {
  IGDB_GAME_ID,
  isCompletionTime,
  MAX_COMPLETION_TIME_GAMES,
  type CompletionTimes,
  type CompletionTimesAnswer,
  type CompletionTimesError,
  type CompletionTimesRequest,
} from "@sortpile/core";
import { UncachedError, type CacheEntry, type MetadataCache } from "./cache.ts";
import { chunks, PROVIDER_BUSY } from "./previews.ts";
import { IGDB_MAX_ROWS, type IgdbClient } from "./providers/igdb/client.ts";
import { QueueFullError, type ProviderQueues } from "./queue.ts";

/** What the cache holds for a game: its completion times, or `null` when IGDB has none. */
export type CachedTimes = CompletionTimes | null;

export interface CompletionTimesServices {
  /** The metadata cache, typed for completion times. Its keys never equal a §5.2 key or a `match:` one. */
  readonly timesCache: MetadataCache<CachedTimes>;
  readonly queues: ProviderQueues;
  readonly igdb: IgdbClient;
}

/** The request body, or why it is refused. */
export function parseCompletionTimesRequest(
  body: unknown,
): CompletionTimesRequest | CompletionTimesError {
  const gameIds: unknown =
    typeof body === "object" && body !== null
      ? (body as { gameIds?: unknown }).gameIds
      : undefined;
  if (!Array.isArray(gameIds))
    return { error: "The body must be { gameIds: string[] }" };
  if (gameIds.length > MAX_COMPLETION_TIME_GAMES)
    return { error: `At most ${MAX_COMPLETION_TIME_GAMES} games per request` };
  if (
    !gameIds.every(
      (id): id is string => typeof id === "string" && IGDB_GAME_ID.test(id),
    )
  )
    return { error: 'Every game id must be an IGDB game id such as "72"' };
  return { gameIds };
}

/** The metadata cache key of a game's completion times. */
export function timesKey(gameId: string): string {
  return `times:igdb:${gameId}`;
}

/** How to settle the wait of a game in a batch. */
interface PendingTimes {
  readonly resolve: (times: CachedTimes) => void;
  readonly reject: (error: Error) => void;
}

/**
 * The completion times of every game, in request order. Each distinct game is answered from the cache or
 * looked up once, even when several concurrent requests share it, and the misses are looked up together,
 * as a task on the `igdb` queue. Answers are cached, "none" included. A failure about this server (no
 * credentials), a full queue and a passing failure of IGDB aren't, and answer `retryLater`.
 */
export async function lookUpCompletionTimes(
  gameIds: readonly string[],
  services: CompletionTimesServices,
): Promise<CompletionTimesAnswer[]> {
  const byId = new Map<string, Promise<CompletionTimesAnswer>>();
  const waiting = new Map<string, PendingTimes>();
  for (const gameId of new Set(gameIds)) {
    // `getOrFetch` calls `load` at once, and only for a key neither cached nor in flight.
    const entry = services.timesCache.getOrFetch(timesKey(gameId), () => {
      const { promise, resolve, reject } = Promise.withResolvers<CachedTimes>();
      waiting.set(gameId, { resolve, reject });
      return promise;
    });
    byId.set(gameId, entry.then(toAnswer));
  }
  for (const batch of chunks([...waiting], IGDB_MAX_ROWS))
    void lookUpBatch(new Map(batch), services);
  return Promise.all(
    gameIds.map((id) => byId.get(id) as Promise<CompletionTimesAnswer>),
  );
}

function toAnswer(entry: CacheEntry<CachedTimes>): CompletionTimesAnswer {
  if (entry.ok) return entry.preview;
  return entry.uncached === true
    ? { error: entry.error, retryLater: true }
    : { error: entry.error };
}

/** One `game_time_to_beats` query for a batch of games, settling each one's wait. Never rejects. */
async function lookUpBatch(
  batch: ReadonlyMap<string, PendingTimes>,
  services: CompletionTimesServices,
): Promise<void> {
  let rows: readonly unknown[];
  try {
    rows = await services.queues
      .for("igdb")
      .run(() =>
        services.igdb.query(
          "game_time_to_beats",
          `fields game_id,hastily,normally,completely,count; where game_id = (${[...batch.keys()].join(",")}); limit ${IGDB_MAX_ROWS};`,
        ),
      );
  } catch (error) {
    const failure =
      error instanceof QueueFullError
        ? new UncachedError(PROVIDER_BUSY)
        : error instanceof Error
          ? error
          : new Error(String(error));
    for (const pending of batch.values()) pending.reject(failure);
    return;
  }
  const byGame = new Map<string, CachedTimes>();
  for (const row of rows) {
    if (typeof row !== "object" || row === null) continue;
    byGame.set(String((row as { game_id?: unknown }).game_id), timesOf(row));
  }
  for (const [gameId, pending] of batch)
    pending.resolve(byGame.get(gameId) ?? null);
}

/** A row's times and count, or `null` when it has no time. */
function timesOf(row: object): CachedTimes {
  const { hastily, normally, completely, count } = row as Record<
    string,
    unknown
  >;
  const times = {
    ...(isCompletionTime(hastily) ? { hastily } : {}),
    ...(isCompletionTime(normally) ? { normally } : {}),
    ...(isCompletionTime(completely) ? { completely } : {}),
  };
  if (Object.keys(times).length === 0) return null;
  return typeof count === "number" && Number.isInteger(count) && count > 0
    ? { ...times, count }
    : times;
}
