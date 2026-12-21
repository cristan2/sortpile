import type { Board, Id, Operation } from "@sortpile/core";

/** The ways a List can move among its Board's Columns (§3.2, §7.5), each as the one operation it takes. */
export interface ListMoves {
  /** Into the Column on the left / right, at its bottom. Absent when there is no such Column. */
  readonly stackLeft?: Operation;
  readonly stackRight?: Operation;
  /** One place up / down within its Column. Absent at the top / bottom, and for a List alone. */
  readonly up?: Operation;
  readonly down?: Operation;
  /** Out of a shared Column into a new Column of its own, right after it. Absent for a List alone. */
  readonly ownColumn?: Operation;
  /**
   * One place left / right. For a List alone in its Column, its Column moves (absent at the edge); for a
   * stacked List, it leaves for a new Column on that side, so both are present.
   */
  readonly left?: Operation;
  readonly right?: Operation;
}

/** What a List can do among its Board's Columns, or none when the Board doesn't hold it. */
export function listMoves(board: Board | undefined, listId: Id): ListMoves {
  const columns = board?.columns ?? [];
  const at = columns.findIndex((c) => c.listIds.includes(listId));
  if (at < 0) return {};
  const column = columns[at]!;
  const row = column.listIds.indexOf(listId);
  const move = (extra: object): Operation =>
    ({ kind: "moveList", listId, ...extra }) as Operation;
  const stackInto = (index: number): Operation => {
    const target = columns[index]!;
    return move({ toColumnId: target.id, toIndex: target.listIds.length });
  };
  const within = (toIndex: number): Operation =>
    move({ toColumnId: column.id, toIndex });
  const alone = column.listIds.length === 1;
  return {
    ...(at > 0 ? { stackLeft: stackInto(at - 1) } : {}),
    ...(at < columns.length - 1 ? { stackRight: stackInto(at + 1) } : {}),
    ...(row > 0 ? { up: within(row - 1) } : {}),
    ...(row < column.listIds.length - 1 ? { down: within(row + 1) } : {}),
    ...(alone ? {} : { ownColumn: move({ newColumnAt: at + 1 }) }),
    ...(alone
      ? {
          ...(at > 0 ? { left: move({ newColumnAt: at - 1 }) } : {}),
          ...(at < columns.length - 1
            ? { right: move({ newColumnAt: at + 1 }) }
            : {}),
        }
      : {
          left: move({ newColumnAt: at }),
          right: move({ newColumnAt: at + 1 }),
        }),
  };
}
