import type { State } from "./state.ts";
import { MY_PILE_ID, type Id } from "./types.ts";

/**
 * Every Pile's id in the order of the Piles panel (§4.6): the user's (`Settings.pilesPanelOrder`), then the
 * Piles it doesn't name, My pile before the Sources and those oldest first. An id in it that names no Pile
 * is passed over, so a stale order does no harm. Not to be confused with a Pile's own Pile order (§4.2).
 */
export function pileIdsInOrder({
  sources,
  settings,
}: Pick<State, "sources" | "settings">): Id[] {
  const order = settings.pilesPanelOrder;
  const places = new Map(order.map((id, index) => [id, index]));
  const place = (id: Id) => places.get(id) ?? order.length;
  const byAge = Object.values(sources)
    .sort((a, b) => a.createdAt - b.createdAt || (a.id < b.id ? -1 : 1))
    .map((source) => source.id);
  return [MY_PILE_ID, ...byAge].sort((a, b) => place(a) - place(b));
}
