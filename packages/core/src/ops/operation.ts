import type { CardColor } from "../model/card-color.ts";
import type { Collection, RecordOf } from "../model/state.ts";
import type {
  Filter,
  Id,
  ItemType,
  ManualPreview,
  MetadataMode,
  Preview,
  Settings,
  Source,
} from "../model/types.ts";
import type { SourceRow } from "../sources/rows.ts";
import type { NewManualPrice } from "./itemOptions.ts";

/** One Card's move in a `moveCards` operation. */
export interface CardMove {
  readonly cardId: Id;
  readonly toListId: Id;
  readonly toIndex: number;
}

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
      /** Compact Cards show their title only (§7.3). Turning it on turns Simple view off. */
      readonly kind: "setBoardCompact";
      readonly boardId: Id;
      readonly compact: boolean;
    }
  | {
      /** Simple view shows Cards as lines of text (§7.3). Turning it on turns Compact view off. */
      readonly kind: "setBoardSimple";
      readonly boardId: Id;
      readonly simple: boolean;
    }
  | {
      /** Show/Hide prices (§5.7.7): hides every Price on the Board and in the Piles panel while it is active. */
      readonly kind: "setBoardShowPrices";
      readonly boardId: Id;
      readonly showPrices: boolean;
    }
  | {
      /** Locks the Board against changes to its name, Lists and Cards, or unlocks it (§3.6). */
      readonly kind: "setBoardLocked";
      readonly boardId: Id;
      readonly locked: boolean;
    }
  | {
      /** Chooses the Piles that the Piles panel leaves out while the Board is open (§7.2); none shows them all. */
      readonly kind: "setBoardHiddenPiles";
      readonly boardId: Id;
      /** The ids of all of them, not only of the newly hidden. */
      readonly pileIds: readonly Id[];
    }
  | {
      /** Chooses the Own pile that takes what is added on the Board (§4.9); `null`: the main default. */
      readonly kind: "setBoardDefaultPile";
      readonly boardId: Id;
      readonly pileId: Id | null;
    }
  | {
      /** The Board's filter (§10.3), which hides Cards in every List; `null` shows them all. */
      readonly kind: "setBoardFilter";
      readonly boardId: Id;
      readonly filter: Filter;
    }
  | {
      readonly kind: "reorderBoards";
      readonly boardId: Id;
      readonly toIndex: number;
    }
  | {
      /** Moves a Pile, My pile included, among the Piles of the Piles panel (§4.6). */
      readonly kind: "reorderPiles";
      readonly pileId: Id;
      readonly toIndex: number;
    }
  | {
      /** Adds the List in a new Column at the end of the Board (§3.2): created ids are the List's, then the Column's. */
      readonly kind: "addList";
      readonly boardId: Id;
      readonly title: string;
    }
  | { readonly kind: "renameList"; readonly listId: Id; readonly title: string }
  | {
      /** The List colour (§7.7): a preset's name or `#rrggbb` sets it, `null` clears it. */
      readonly kind: "setListColor";
      readonly listId: Id;
      readonly color: CardColor | null;
    }
  | {
      /** The Board colour (§7.7), as `setListColor` sets a List's. */
      readonly kind: "setBoardColor";
      readonly boardId: Id;
      readonly color: CardColor | null;
    }
  | {
      /** The Pile colour (§7.7), as `setListColor` sets a List's. */
      readonly kind: "setPileColor";
      readonly pileId: Id;
      readonly color: CardColor | null;
    }
  /** Chooses the main default (§4.9): the Own pile for what is added on a Board without its own. */
  | { readonly kind: "setDefaultPile"; readonly pileId: Id }
  | {
      /** Makes an Own pile, empty (§4.9). Options left out take their defaults: Mixed, and no shared metadata. */
      readonly kind: "createPile";
      readonly name: string;
      readonly options?: PileOptions;
    }
  | {
      /** Renames an Own pile the user made. My pile keeps its name. */
      readonly kind: "renamePile";
      readonly pileId: Id;
      readonly name: string;
    }
  | {
      /** Changes the options of an Own pile the user made, for what is added to it from now on (§5.5.3). */
      readonly kind: "setPileOptions";
      readonly pileId: Id;
      readonly options: PileOptions;
    }
  | {
      /** Gives every Item of an Own pile the Pile's options, as `applyImportOptions` does for a Source's. */
      readonly kind: "applyPileOptions";
      readonly pileId: Id;
    }
  | {
      /**
       * Deletes an Own pile the user made; My pile can't be. With `keepItems` its Items go to My pile, with
       * their Cards. Otherwise they are deleted with them, except those a Source delivers too.
       */
      readonly kind: "deletePile";
      readonly pileId: Id;
      readonly keepItems: boolean;
    }
  | {
      /**
       * Deletes the List and its Cards, and its Column when that leaves it empty (§3.2). With `keepItems` the
       * Cards' Items stay in their Piles. Otherwise they are deleted too, from every Board and Pile.
       */
      readonly kind: "deleteList";
      readonly listId: Id;
      readonly keepItems: boolean;
    }
  | {
      /** Moves a Column, with all its Lists, to an index among its Board's Columns. */
      readonly kind: "moveColumn";
      readonly columnId: Id;
      readonly toIndex: number;
    }
  | MoveListOperation
  | {
      /**
       * Moves a List, with all its Cards, to another Board, into a Column of its own at the end (§3.2). A
       * List alone in its Column takes the Column along, with its id; otherwise the new Column's id is the
       * created id. A Card stays a Card even when its Item is Placed there already (§3.4).
       */
      readonly kind: "moveListToBoard";
      readonly listId: Id;
      readonly toBoardId: Id;
    }
  | {
      readonly kind: "addItemsFromLines";
      /** The add box's text: one Item per line (§7.4). */
      readonly text: string;
      /**
       * When set, each new Item also gets a Card on this List, from `index` on (default: the end), unless
       * it is Placed on the List's Board already, through a Duplicate's Card or an earlier line's (§3.4,
       * §7.4): that line gets no second Card.
       */
      readonly listId?: Id;
      readonly index?: number;
      /** The Own pile the Items go to. Missing: the Default Pile of the List's Board, or the main default (§4.9). */
      readonly pileId?: Id;
    }
  | {
      /**
       * Moves Items from their Own piles to another (§4.9). Their Cards stay. Refused, whole, for an Item that
       * only Sources deliver.
       */
      readonly kind: "moveItemsToPile";
      readonly itemIds: readonly Id[];
      readonly pileId: Id;
    }
  | AddPageOperation
  | {
      readonly kind: "placeItem";
      readonly itemId: Id;
      readonly listId: Id;
      readonly index: number;
    }
  | {
      /**
       * Puts a Card for each Item at the end of a List, in the order given; the new Cards' ids are the created
       * ids. It skips what `itemsToPlace` leaves out: an Item Placed on the List's Board already, whose Card
       * never moves (unlike `placeItem`), and a Duplicate of an earlier one (§3.4).
       */
      readonly kind: "placeItems";
      readonly itemIds: readonly Id[];
      readonly listId: Id;
    }
  | {
      /**
       * As `placeItems`, on a new List of the Board, in a Column of its own at the end (§3.2). Created ids are
       * the List's, then the Column's, then the Cards'.
       */
      readonly kind: "placeItemsInNewList";
      readonly itemIds: readonly Id[];
      readonly boardId: Id;
      readonly title: string;
    }
  | {
      readonly kind: "moveCard";
      readonly cardId: Id;
      readonly toListId: Id;
      readonly toIndex: number;
    }
  | {
      /** Moves a Card to a new List of its Board, in a Column of its own (§18.6). */
      readonly kind: "moveCardToNewList";
      readonly cardId: Id;
      readonly title: string;
    }
  | {
      /**
       * Moves several Cards as one operation (§7.4's "Move it here"), each within its own Board. All are
       * taken off their Lists first, then put in by ascending `toIndex`, each a position in its List's
       * resulting order.
       */
      readonly kind: "moveCards";
      readonly moves: readonly CardMove[];
    }
  | { readonly kind: "deleteCard"; readonly cardId: Id }
  | {
      readonly kind: "editCard";
      readonly cardId: Id;
      /** A string sets it, `null` clears it, absent leaves it. */
      readonly titleOverride?: string | null;
      readonly note?: string | null;
      /** A preset's name or `#rrggbb` (§7.7). */
      readonly color?: CardColor | null;
      /** `true` checks the Card, `false` unchecks it (§7.8). */
      readonly checked?: boolean;
    }
  | {
      readonly kind: "editItem";
      readonly itemId: Id;
      /** Replaces the Item's content: setting `text` makes it a Plain-text Item, `targetUrl` a URL Item. */
      readonly text?: string;
      readonly targetUrl?: string;
      /** The Item's own Type (§5.5.3): a Type sets it, `null` clears it, absent leaves it. */
      readonly type?: ItemType | null;
      /**
       * Where its preview comes from (§5.4, §5.5.3), set after any content change. A Plain-text Item is
       * always `target`, and `custom` needs a custom Metadata URL. A new Metadata URL drops the old preview.
       */
      readonly metadataMode?: MetadataMode;
      /**
       * The page its preview comes from when `metadataMode` is `custom` (§5.4): an `http(s)` URL, set before
       * the mode. Changing it while the mode is `custom` drops the old preview.
       */
      readonly customMetadataUrl?: string;
      /** The title and image typed by hand (§5.1): a value sets it, `null` clears it, absent leaves it. */
      readonly manualPreview?: ManualPreview | null;
      /**
       * The Price typed by hand (§5.7.4), in whole minor units: a value sets it, typed now, `null` clears
       * it, absent leaves it. The fetched Price stays.
       */
      readonly manualPrice?: NewManualPrice | null;
      /**
       * The completion time typed by hand (§5.8), in seconds: a value sets it, `null` clears it, absent
       * leaves it. The fetched ones stay.
       */
      readonly manualCompletionTime?: number | null;
      /**
       * The User tags the user gives the Item in sortpile, replacing its own (§4.3): trimmed, each once
       * without case. Its Sources' tags stay on its origins. Absent leaves them.
       */
      readonly userTags?: readonly string[];
    }
  | { readonly kind: "deleteItem"; readonly itemId: Id }
  | {
      /** Creates a Source and fills its Pile with the rows of its first fetch (§4.1). */
      readonly kind: "addSource";
      readonly source: NewSource;
      readonly rows: readonly SourceRow[];
    }
  | {
      /** The changes a fetch makes to a Source's Pile (§4.3), undone as one (§9.2). */
      readonly kind: "refreshSource";
      readonly sourceId: Id;
      readonly rows: readonly SourceRow[];
    }
  | {
      /**
       * Adds what a fetch of a Source's latest entries holds and the Pile lacks (§4.3's top-up), undone
       * as one: the Letterboxd diary's RSS feed (§6). Never removes or reranks an Item.
       */
      readonly kind: "topUpSource";
      readonly sourceId: Id;
      readonly rows: readonly SourceRow[];
    }
  | {
      readonly kind: "renameSource";
      readonly sourceId: Id;
      readonly name: string;
    }
  | {
      readonly kind: "setSourceOptions";
      readonly sourceId: Id;
      readonly options: SourceOptions;
    }
  | {
      /**
       * Gives every Item of a Source's Pile the Source's import options (§5.5.3), as if it came in now:
       * its Type (from its URL for a `mixed` Source) and its metadata mode. An Item is shared, so one
       * that is also in another Pile changes there too. "Include prices" needs nothing here: it stays on
       * the Source, and which Prices show is worked out from it as they show (§5.7.5).
       */
      readonly kind: "applyImportOptions";
      readonly sourceId: Id;
    }
  | {
      /** §4.5: with `keepCards`, the Items with Cards that no other Pile holds become Orphans; otherwise they go with their Cards. */
      readonly kind: "deleteSource";
      readonly sourceId: Id;
      readonly keepCards: boolean;
    }
  | {
      /**
       * Several operations as one: undone in one step, and none applies when one is impossible. The Card
       * editor's Save uses it to change a Card and its Item together. It can't hold a `batch` or a `restore`.
       */
      readonly kind: "batch";
      readonly operations: readonly Operation[];
    }
  | RestoreOperation;

/** Where a page's Card goes (§18.3): the end of a List, or a new List in a Column of its own on a Board. */
export type PageDestination =
  | { readonly listId: Id }
  | { readonly boardId: Id; readonly newListTitle: string };

/**
 * Adds a page to an Own pile, with what was read from it and what the user typed (§18.3, §18.4), and a Card where
 * it should go. When an Own pile already has the page, its Item is updated instead (§18.6). `pageOutcome` says
 * beforehand what it will do: a page whose `id` is an Item's already changes nothing, one Placed on the
 * destination's Board gets no second Card, and a destination that can't take a Card leaves the Item in its
 * Pile without one, and so without its note.
 */
export interface AddPageOperation {
  readonly kind: "addPage";
  /**
   * The Own pile a new Item goes to. Any other id, such as `DEFAULT_PILE_ID` or that of a Pile deleted since, or none:
   * the Default Pile of the destination's Board (§4.9). An Item that an Own pile has already stays there.
   */
  readonly pileId?: Id;
  /** The new Item's id, if one is made, so that a page handed over twice is added once. */
  readonly id: Id;
  readonly targetUrl: string;
  /**
   * What the page gave. Missing for one that couldn't be read. Its `fetchedAt`, and its Price's, are when it
   * was read.
   */
  readonly preview?: Preview;
  /** The page's JSON-LD type, which gives a Type (§5.5.1) when neither `type` nor the URL does. */
  readonly pageType?: string;
  /** Missing: its Pile alone, with no Card. */
  readonly destination?: PageDestination;
  /** What the user typed or changed: only that, never what the page gave. */
  readonly type?: ItemType;
  readonly manualPreview?: ManualPreview;
  readonly manualPrice?: NewManualPrice;
  readonly userTags?: readonly string[];
  /** The new Card's note. A Card that is there already keeps its own. */
  readonly note?: string;
}

/**
 * Moves a List within its Board: into an existing Column at `toIndex` (top to bottom, the List's own Column
 * included), or into a new Column at `newColumnAt` among the Board's Columns. Either way, a Column it leaves
 * empty is removed, and the indexes are positions in the resulting order. A new Column's id is the created id;
 * a List alone in its Column moved to a new Column moves that Column instead, keeping its id.
 */
export type MoveListOperation =
  | {
      readonly kind: "moveList";
      readonly listId: Id;
      readonly toColumnId: Id;
      readonly toIndex: number;
    }
  | {
      readonly kind: "moveList";
      readonly listId: Id;
      readonly newColumnAt: number;
    };

/**
 * What the Add pile dialog gives (§4.1). Options left out take their defaults: type `mixed`, no shared
 * metadata, no auto-refresh, and "Include prices" as its kind has it (§5.7.5).
 */
export interface NewSource {
  readonly kind: Source["kind"];
  readonly name: string;
  readonly config: Source["config"];
  readonly type?: ItemType | "mixed";
  readonly useSharedMetadata?: boolean;
  readonly includePrices?: boolean;
  readonly autoRefresh?: boolean;
}

/** The options of an Own pile the user made (§5.5.3). Absent leaves one as it is. */
export interface PileOptions {
  readonly type?: ItemType | "mixed";
  readonly useSharedMetadata?: boolean;
}

/**
 * The settings of a Source that can change after it is added. Absent leaves one as it is. The import
 * options apply to Items added later only (§5.5.3).
 */
export interface SourceOptions {
  readonly config?: Source["config"];
  readonly type?: ItemType | "mixed";
  readonly useSharedMetadata?: boolean;
  /** §5.7.5. Takes effect at once, since it decides only which Prices show. */
  readonly includePrices?: boolean;
  readonly autoRefresh?: boolean;
}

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
