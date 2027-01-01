import type { State } from "./state.ts";
import { MY_PILE_ID, type Entity, type Id } from "./types.ts";

/** Whether an id names a Pile that the user fills by hand: My pile, or one they made. */
export const isOwnPile = ({ piles }: Pick<State, "piles">, id: Id): boolean =>
  id === MY_PILE_ID || Object.hasOwn(piles, id);

/** Whether an id names any Pile, an Own pile or a Source's. */
export const isPile = (
  state: Pick<State, "piles" | "sources">,
  id: Id,
): boolean => isOwnPile(state, id) || Object.hasOwn(state.sources, id);

/**
 * Every Pile's id in the order of the Piles panel (§4.6): the user's (`Settings.pilesPanelOrder`), then the
 * Piles it doesn't name: My pile, the Own piles the user made, then the Sources', each kind oldest first. An id
 * in it that names no Pile is passed over, so a stale order does no harm. Not to be confused with a Pile's own
 * Pile order (§4.2).
 */
export function pileIdsInOrder({
  sources,
  piles,
  settings,
}: Pick<State, "sources" | "piles" | "settings">): Id[] {
  const order = settings.pilesPanelOrder;
  const places = new Map(order.map((id, index) => [id, index]));
  const place = (id: Id) => places.get(id) ?? order.length;
  return [MY_PILE_ID, ...idsByAge(piles), ...idsByAge(sources)].sort(
    (a, b) => place(a) - place(b),
  );
}

const idsByAge = (records: Readonly<Record<Id, Entity>>): Id[] =>
  Object.values(records)
    .sort((a, b) => a.createdAt - b.createdAt || (a.id < b.id ? -1 : 1))
    .map((record) => record.id);
