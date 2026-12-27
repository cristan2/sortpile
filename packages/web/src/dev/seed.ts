import {
  apply,
  emptyState,
  SECONDS_PER_HOUR,
  sequentialIds,
  type Context,
  type Filter,
  type Item,
  type Operation,
  type State,
  type Storage,
} from "@sortpile/core";
import { DEMO_VALUE, demoState } from "./demo.ts";

/**
 * The large Board of the performance budget (SPEC §14.1), for development builds only: `main.ts` loads
 * this module behind `import.meta.env.DEV`, so a production build has none of it. Open the dev server
 * with `?seed=perf` to get the Board, or `?seed=perf-stacked` to get it with its Lists stacked in pairs
 * (§7.12): each even List under the one before it, so five Columns of two. `?seed=perf-filtered` gets it
 * with a filter that tests every Card and hides none, since the seed has no store facts.
 */

const SEED_PARAM = "seed";
const SEED_VALUE = "perf";
const SEED_STACKED_VALUE = "perf-stacked";
const SEED_FILTERED_VALUE = "perf-filtered";
export const SEED_QUERY = `${SEED_PARAM}=${SEED_VALUE}`;
export const SEED_STACKED_QUERY = `${SEED_PARAM}=${SEED_STACKED_VALUE}`;
export const SEED_FILTERED_QUERY = `${SEED_PARAM}=${SEED_FILTERED_VALUE}`;
export const SEED_DEMO_QUERY = `${SEED_PARAM}=${DEMO_VALUE}`;
export const SEED_LIST_COUNT = 10;
/** How many Lists the stacked seed puts in each Column. */
export const SEED_STACK_HEIGHT = 2;
export const SEED_CARD_COUNT = 1000;
/** Every Nth Card is a Plain-text Item; the rest are URLs. */
const TEXT_EVERY = 3;
/** Every Nth Card has a note. */
const NOTE_EVERY = 5;
/** Every URL Item has a preview (T8); every Nth one has no image in it, and every Nth one no rating. */
const NO_IMAGE_EVERY = 4;
const NO_RATING_EVERY = 3;
/** Every Nth URL Item has no Price (§5.7), and every Nth one with a Price has a discount. */
const NO_PRICE_EVERY = 2;
const DISCOUNT_EVERY = 5;
/** Every Nth URL Item has no completion time (§5.8); the others' cycle below this many hours. */
const NO_TIME_EVERY = 3;
const TIME_HOURS_CYCLE = 90;
/** A priced URL Item's amount: its whole euros cycle below this, and its cents are always these. */
const PRICE_EUROS_CYCLE = 60;
const PRICE_CENTS = 99;
/** A discounted Item's original amount is this many times its whole euros. */
const ORIGINAL_EUROS_FACTOR = 2;
const CENTS_PER_EURO = 100;
/** A small image that needs no network, so the timed tests measure the Board and not the downloads. */
const SEED_IMAGE_URL =
  "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAABAAAAAJCAIAAAC0SDtlAAAAFElEQVR4nGOIrl9GEmIY1TAoNAAA7mDYAWRh42gAAAAASUVORK5CYII=";

/**
 * The same data on every call: ids and times come from counters, not from chance or the clock, except the
 * previews' `fetchedAt`, which is `previewsFetchedAt` when given so that the app finds them fresh.
 */
export function seedState(previewsFetchedAt?: number, stacked = false): State {
  let time = Date.UTC(2026, 0, 1);
  const ctx: Context = { newId: sequentialIds("seed"), now: () => time++ };

  let state = emptyState();
  const run = (op: Operation) => {
    const result = apply(state, op, ctx);
    state = result.state;
    return result.createdIds;
  };

  const [boardId] = run({ kind: "createBoard", name: "Performance" });
  if (boardId === undefined) throw new Error("The seed made no Board.");
  const perList = SEED_CARD_COUNT / SEED_LIST_COUNT;
  for (let list = 0; list < SEED_LIST_COUNT; list++) {
    const [listId] = run({
      kind: "addList",
      boardId,
      title: `List ${list + 1}`,
    });
    if (listId === undefined) throw new Error("The seed made no List.");
    const columns = state.boards[boardId]?.columns ?? [];
    const above = columns.at(-2);
    if (stacked && list % SEED_STACK_HEIGHT !== 0 && above !== undefined)
      run({
        kind: "moveList",
        listId,
        toColumnId: above.id,
        toIndex: above.listIds.length,
      });
    const lines = Array.from({ length: perList }, (_, index) => {
      const n = list * perList + index + 1;
      return n % TEXT_EVERY === 0
        ? `Plain-text Item ${n}, with enough words to wrap onto a second line`
        : `https://example.com/things/${n}-a-thing-with-a-long-enough-path`;
    });
    run({ kind: "addItemsFromLines", text: lines.join("\n"), listId });
    for (const [index, cardId] of (
      state.lists[listId]?.cardIds ?? []
    ).entries()) {
      if (index % NOTE_EVERY === 0)
        run({ kind: "editCard", cardId, note: "A note on this Card." });
    }
  }
  const fetchedAt = previewsFetchedAt ?? time;
  const items = Object.fromEntries(
    Object.values(state.items).map((item, index) => {
      if (item.targetUrl === undefined) return [item.id, item];
      const n = index + 1;
      const preview = {
        title: `Thing ${n}, a title that wraps`,
        site: "example.com",
        ...(n % NO_IMAGE_EVERY === 0 ? {} : { imageUrl: SEED_IMAGE_URL }),
        ...(n % NO_RATING_EVERY === 0 ? {} : { rating: n % 101 }),
        ...(n % NO_PRICE_EVERY === 0
          ? {}
          : {
              price: {
                amount: (n % PRICE_EUROS_CYCLE) * CENTS_PER_EURO + PRICE_CENTS,
                currency: "EUR",
                ...(n % DISCOUNT_EVERY === 0
                  ? {
                      originalAmount:
                        (n % PRICE_EUROS_CYCLE) *
                          CENTS_PER_EURO *
                          ORIGINAL_EUROS_FACTOR +
                        PRICE_CENTS,
                    }
                  : {}),
                fetchedAt,
              },
            }),
        fetchedAt,
      };
      if (n % NO_TIME_EVERY === 0) return [item.id, { ...item, preview }];
      const gameId = String(n);
      const game: Item = {
        ...item,
        preview,
        type: "game",
        catalogEntry: {
          catalog: "igdb",
          id: gameId,
          url: `https://www.igdb.com/games/thing-${n}`,
        },
        completionTimes: {
          normally: (1 + (n % TIME_HOURS_CYCLE)) * SECONDS_PER_HOUR,
          count: n,
          gameId,
          fetchedAt,
        },
      };
      return [item.id, game];
    }),
  );
  return { ...state, items };
}

/** The seed with its Board filtered. */
function filteredSeedState(previewsFetchedAt: number): State {
  const state = seedState(previewsFetchedAt);
  const filter: Filter = {
    released: "exclude",
    hasDemo: "exclude",
    earlyAccess: "exclude",
  };
  return {
    ...state,
    boards: Object.fromEntries(
      Object.values(state.boards).map((board) => [
        board.id,
        { ...board, filter },
      ]),
    ),
  };
}

/**
 * Stores the seed when the address asks for it. Only into empty storage, so that the address can't
 * replace data typed into a development build.
 */
export async function seedIfAsked(storage: Storage): Promise<void> {
  const query = new URLSearchParams(location.search);
  const seed = query.has(SEED_PARAM, SEED_VALUE)
    ? seedState
    : query.has(SEED_PARAM, SEED_STACKED_VALUE)
      ? (fetchedAt: number) => seedState(fetchedAt, true)
      : query.has(SEED_PARAM, SEED_FILTERED_VALUE)
        ? filteredSeedState
        : query.has(SEED_PARAM, DEMO_VALUE)
          ? demoState
          : undefined;
  if (seed === undefined) return;
  const { boards, items } = await storage.load();
  if (Object.keys(boards).length + Object.keys(items).length > 0) return;
  await storage.replaceAll(seed(Date.now()));
}
