import {
  COMPLETION_TIMES_MAX_AGE_MS,
  completionTimesGameId,
  fetchedCompletionTimes,
  isCompletionTimesError,
  MAX_COMPLETION_TIME_GAMES,
  neededCompletionTimes,
  type CompletionTimesAnswer,
  type CompletionTimesResponse,
  type FetchedCompletionTimes,
  type Id,
  type Item,
  type State,
} from "@sortpile/core";
import { BatchAsker, type BatchAskerOptions } from "./batchAsker.ts";

/**
 * Completion times kept with their Items (§5.8). Storing them is not an operation (§9.2): they are fetched
 * data, not a change the user made, so it isn't undone, and undo doesn't take them away.
 */

/** Most `POST /api/catalog/completion-times` requests under way at once: they are never urgent. */
export const MAX_PARALLEL_COMPLETION_TIMES_REQUESTS = 1;

/** The Items that take the completion times fetched for their game, by game id, with them stored on them. */
export function itemsWithCompletionTimes(
  state: State,
  times: ReadonlyMap<string, FetchedCompletionTimes>,
): Record<Id, Item> {
  const changed: Record<Id, Item> = {};
  for (const item of Object.values(state.items)) {
    const gameId = completionTimesGameId(item);
    const fetched = gameId === undefined ? undefined : times.get(gameId);
    if (fetched === undefined) continue;
    const old = fetchedCompletionTimes(item);
    if (old !== undefined && old.fetchedAt >= fetched.fetchedAt) continue;
    changed[item.id] = { ...item, completionTimes: fetched };
  }
  return changed;
}

/**
 * After an undo or a redo, which puts whole records back (§9), the Items among `itemIds` that had newer
 * completion times before it, with them carried over. Only while they are still of the Item's game.
 */
export function carriedCompletionTimes(
  before: State,
  after: State,
  itemIds: Iterable<Id>,
): Record<Id, Item> {
  const carried: Record<Id, Item> = {};
  for (const id of itemIds) {
    const times = before.items[id]?.completionTimes;
    const current = after.items[id];
    if (
      times === undefined ||
      current === undefined ||
      times.gameId !== completionTimesGameId(current)
    )
      continue;
    const now = fetchedCompletionTimes(current);
    if (now !== undefined && now.fetchedAt >= times.fetchedAt) continue;
    carried[id] = { ...current, completionTimes: times };
  }
  return carried;
}

export interface CompletionTimesLoaderDeps {
  /** The current data, read when a pass starts. */
  readonly state: () => State;
  /** Asks the server; rejects when the request fails as a whole. */
  readonly fetch: (
    gameIds: readonly string[],
  ) => Promise<CompletionTimesResponse>;
  /** Keeps the times fetched, "none" included, by game id. */
  readonly store: (times: ReadonlyMap<string, FetchedCompletionTimes>) => void;
}

export interface CompletionTimesLoaderOptions extends BatchAskerOptions {
  /** How old fetched times may get before they are asked for again. */
  readonly maxAge?: number;
  readonly now?: () => number;
}

/**
 * Fetches the completion times Items lack or whose times have grown old (§5.8), in batches and with the
 * retries of `BatchAsker`, in requests of its own: nothing waits for them, and no Pile counts them as
 * loading. An answer is kept for the session, so an Item that gets the same game later takes it without a
 * request. A game answered with an error isn't asked about again this session.
 *
 * A pass runs when the app opens, and for the Items that got a catalog entry or that an operation touched.
 */
export class CompletionTimesLoader {
  readonly #deps: CompletionTimesLoaderDeps;
  readonly #asker: BatchAsker<string, CompletionTimesAnswer>;
  readonly #maxAge: number;
  readonly #now: () => number;
  /** Games answered this session: with their times, or `null` for an error. */
  readonly #answered = new Map<string, FetchedCompletionTimes | null>();

  constructor(
    deps: CompletionTimesLoaderDeps,
    options: CompletionTimesLoaderOptions = {},
  ) {
    this.#deps = deps;
    this.#maxAge = options.maxAge ?? COMPLETION_TIMES_MAX_AGE_MS;
    this.#now = options.now ?? Date.now;
    this.#asker = new BatchAsker(
      {
        fetch: async (gameIds) => (await deps.fetch(gameIds)).times,
        isLater: (answer) =>
          isCompletionTimesError(answer) && answer.retryLater === true,
        settle: (answers) => this.#settle(answers),
        what: "completion times",
      },
      {
        ...options,
        batchSize: options.batchSize ?? MAX_COMPLETION_TIME_GAMES,
        maxParallel:
          options.maxParallel ?? MAX_PARALLEL_COMPLETION_TIMES_REQUESTS,
      },
    );
  }

  /**
   * Starts fetching the times that the given Items, or all Items, need. Resolves once no request is under
   * way or waiting, this pass's and any other's.
   */
  load(itemIds?: Iterable<Id>): Promise<void> {
    const { items } = this.#deps.state();
    const now = this.#now();
    const known = new Map<string, FetchedCompletionTimes>();
    for (const id of itemIds ?? Object.keys(items)) {
      const item = items[id];
      if (item === undefined) continue;
      const gameId = neededCompletionTimes(item, now, this.#maxAge);
      if (gameId === undefined) continue;
      const answer = this.#answered.get(gameId);
      if (answer === null) continue;
      if (answer !== undefined && now - answer.fetchedAt <= this.#maxAge)
        known.set(gameId, answer);
      else this.#asker.add(gameId, gameId);
    }
    if (known.size > 0) this.#deps.store(known);
    this.#asker.pump();
    return this.#asker.whenIdle();
  }

  /** Asks for nothing more, as long as this loader lives: what waits is dropped, unanswered. */
  stop(): void {
    this.#asker.stop();
  }

  #settle(
    answers: ReadonlyMap<string, CompletionTimesAnswer | undefined>,
  ): void {
    const fetchedAt = this.#now();
    const fetched = new Map<string, FetchedCompletionTimes>();
    for (const [gameId, answer] of answers) {
      if (answer === undefined || isCompletionTimesError(answer)) {
        this.#answered.set(gameId, null);
        continue;
      }
      const times = { ...answer, gameId, fetchedAt };
      this.#answered.set(gameId, times);
      fetched.set(gameId, times);
    }
    if (fetched.size > 0) this.#deps.store(fetched);
  }
}
