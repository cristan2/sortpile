import {
  apply,
  emptyState,
  sequentialIds,
  type Context,
  type Operation,
  type State,
  type Storage,
} from "@sortpile/core";

/**
 * The large Board of the performance budget (SPEC §14.1), for development builds only: `main.ts` loads
 * this module behind `import.meta.env.DEV`, so a production build has none of it. Open the dev server
 * with `?seed=perf` to get the Board.
 */

const SEED_PARAM = "seed";
const SEED_VALUE = "perf";
export const SEED_QUERY = `${SEED_PARAM}=${SEED_VALUE}`;
export const SEED_LIST_COUNT = 10;
export const SEED_CARD_COUNT = 1000;
/** Every Nth Card is a Plain-text Item; the rest are URLs. */
const TEXT_EVERY = 3;
/** Every Nth Card has a note. */
const NOTE_EVERY = 5;

/** The same data on every call: ids and times come from counters, not from chance or the clock. */
export function seedState(): State {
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
  return state;
}

/**
 * Stores the seed when the address asks for it. Only into empty storage, so that the address can't
 * replace data typed into a development build.
 */
export async function seedIfAsked(storage: Storage): Promise<void> {
  const query = new URLSearchParams(location.search);
  if (!query.has(SEED_PARAM, SEED_VALUE)) return;
  const { boards, items } = await storage.load();
  if (Object.keys(boards).length + Object.keys(items).length > 0) return;
  await storage.replaceAll(seedState());
}
