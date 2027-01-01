import type { Id } from "@sortpile/core";

/**
 * What is being dragged (§8.4, §8.5): a Card, an Item's row in the Pile it shows in, a List by its header,
 * a Board in the Board picker, or a Pile by its header row.
 */
export type DragSource =
  | { readonly kind: "card"; readonly cardId: Id }
  | { readonly kind: "item"; readonly itemId: Id; readonly pileId: Id }
  | { readonly kind: "list"; readonly listId: Id }
  | { readonly kind: "board"; readonly boardId: Id }
  | { readonly kind: "pile"; readonly pileId: Id };

export type DragSourceKind = DragSource["kind"];

/** The side of a Column that a Card or an Item is sent to (§7.5, §8.11). */
export type Side = "left" | "right";

/** The id a source has among a drop zone's entries. */
export function sourceId(source: DragSource): Id {
  switch (source.kind) {
    case "card":
      return source.cardId;
    case "item":
      return source.itemId;
    case "list":
      return source.listId;
    case "board":
      return source.boardId;
    case "pile":
      return source.pileId;
  }
}

/**
 * Where it can be dropped: among a List's Cards, among a Board's Columns (a List dropped there becomes a
 * Column of its own), among a Column's Lists, among the Boards, among the Piles, or in a Pile.
 */
export type DropTarget =
  | { readonly kind: "list"; readonly listId: Id }
  | { readonly kind: "board"; readonly boardId: Id }
  | { readonly kind: "column"; readonly columnId: Id }
  | { readonly kind: "boards" }
  | { readonly kind: "piles" }
  | { readonly kind: "pile"; readonly pileId: Id };

/** What the module reports when a drag ends on a drop zone. The app turns it into an operation. */
export interface Drop {
  readonly source: DragSource;
  readonly target: DropTarget;
  /** The gap among the zone's entries as they were shown: 0 is before the first. Always 0 in a `whole` zone. */
  readonly gap: number;
  /** The ids of the zone's entries as they were shown when the drag started, in order. */
  readonly shownIds: readonly Id[];
}
