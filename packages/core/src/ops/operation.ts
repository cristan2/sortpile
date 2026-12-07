import type { Collection, RecordOf } from "../model/state.ts";
import type { Id, Settings } from "../model/types.ts";

/**
 * Every change to Boards, Lists, Cards, Items or Sources, as a plain serializable object (§9.1).
 * Indexes are positions in the resulting order, clamped to the valid range.
 */
export type Operation =
  | { readonly kind: "createBoard"; readonly name: string }
  | {
      readonly kind: "renameBoard";
      readonly boardId: Id;
      readonly name: string;
    }
  | { readonly kind: "deleteBoard"; readonly boardId: Id }
  | {
      /** Compact Cards show their title only (§7.3). */
      readonly kind: "setBoardCompact";
      readonly boardId: Id;
      readonly compact: boolean;
    }
  | {
      readonly kind: "reorderBoards";
      readonly boardId: Id;
      readonly toIndex: number;
    }
  | { readonly kind: "addList"; readonly boardId: Id; readonly title: string }
  | { readonly kind: "renameList"; readonly listId: Id; readonly title: string }
  | { readonly kind: "deleteList"; readonly listId: Id }
  | {
      readonly kind: "reorderLists";
      readonly listId: Id;
      readonly toIndex: number;
    }
  | {
      readonly kind: "addItemsFromLines";
      /** The add box's text: one Item per line (§7.4). */
      readonly text: string;
      /** When set, each new Item also gets a Card on this List, from `index` on (default: the end). */
      readonly listId?: Id;
      readonly index?: number;
    }
  | {
      readonly kind: "placeItem";
      readonly itemId: Id;
      readonly listId: Id;
      readonly index: number;
    }
  | {
      readonly kind: "moveCard";
      readonly cardId: Id;
      readonly toListId: Id;
      readonly toIndex: number;
    }
  | { readonly kind: "deleteCard"; readonly cardId: Id }
  | {
      readonly kind: "editCard";
      readonly cardId: Id;
      /** A string sets it, `null` clears it, absent leaves it. */
      readonly titleOverride?: string | null;
      readonly note?: string | null;
    }
  | {
      readonly kind: "editItem";
      readonly itemId: Id;
      /** Replaces the Item's content: setting `text` makes it a Plain-text Item, `targetUrl` a URL Item. */
      readonly text?: string;
      readonly targetUrl?: string;
    }
  | { readonly kind: "deleteItem"; readonly itemId: Id }
  | {
      /**
       * Several operations as one: undone in one step, and none applies when one is impossible. The Card
       * editor's Save uses it to change a Card and its Item together. It can't hold a `batch` or a `restore`.
       */
      readonly kind: "batch";
      readonly operations: readonly Operation[];
    }
  | RestoreOperation;

/** The previous value of every record an operation changed: `null` for one that didn't exist. */
export type RestorePatch = {
  readonly [C in Collection]?: Readonly<Record<Id, RecordOf<C> | null>>;
} & {
  /** Only the Settings fields the operation changed. */
  readonly settings?: Partial<Settings>;
};

/**
 * Puts records back as they were. `apply` returns one as the inverse of every operation,
 * and applying it returns the forward change as its own inverse, so undo and redo (B3) are both `apply`.
 */
export interface RestoreOperation {
  readonly kind: "restore";
  readonly patch: RestorePatch;
}

export type OperationKind = Operation["kind"];
