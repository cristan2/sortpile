// The shapes of `POST /api/catalog/completion-times` (SPEC §12.2), shared by the web app and the server.
import type { CompletionTimes } from "../model/types.ts";

export const COMPLETION_TIMES_PATH = "/api/catalog/completion-times";

/** Most games in one request *(default, §12.2)*. */
export const MAX_COMPLETION_TIME_GAMES = 500;

/**
 * Most digits in an IGDB game id. IGDB's have up to 6 today; this leaves room, and bounds the IGDB query
 * and the cache key.
 */
export const MAX_IGDB_GAME_ID_DIGITS = 10;

/** An IGDB game id, such as `72`, the `id` of an IGDB catalog entry: digits, no leading zero. */
export const IGDB_GAME_ID = new RegExp(
  `^[1-9]\\d{0,${MAX_IGDB_GAME_ID_DIGITS - 1}}$`,
);

export interface CompletionTimesRequest {
  /** IGDB game ids. */
  readonly gameIds: readonly string[];
}

/** Why a game has no answer this time. */
export interface CompletionTimesError {
  readonly error: string;
  /** Set when the server couldn't look the game up this time: ask again later. */
  readonly retryLater?: true;
}

/** The game's times, `null` when IGDB has none, or why there is no answer. */
export type CompletionTimesAnswer =
  CompletionTimes | null | CompletionTimesError;

/** One answer for every game, in request order. */
export interface CompletionTimesResponse {
  readonly times: readonly CompletionTimesAnswer[];
}

/** Tells an error from times or `null`, or from a parsed request. */
export function isCompletionTimesError<T extends object | null>(
  value: T | CompletionTimesError,
): value is CompletionTimesError {
  return value !== null && "error" in value;
}
