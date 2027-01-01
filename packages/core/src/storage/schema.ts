import { handAddedMetadataMode, typeOfUrl } from "../model/catalog.ts";
import type { Collection } from "../model/state.ts";
import {
  MY_PILE_ID,
  type Id,
  type Item,
  type ItemType,
} from "../model/types.ts";

/** Stored data of any schema version. Only the current version's has the shape of `State`. */
export type StoredData = {
  readonly [C in Collection]: Readonly<Record<Id, object>>;
} & { readonly settings: object };

/**
 * One change of the data's shape. `migrate` is synchronous, because IndexedDB closes a transaction
 * that waits on anything else.
 */
export interface Migration {
  readonly from: number;
  readonly to: number;
  readonly migrate: (data: StoredData) => StoredData;
}

/** A data shape's version, and the migrations that lead up to it, in order. */
export interface Schema {
  readonly version: number;
  readonly migrations: readonly Migration[];
}

/**
 * Version 2 (F4): Sources lose `metadataProvider`, since the Type implies the Catalog (§2, §5.5.2).
 * Items need nothing: their `metadataMode` already says catalog or not.
 */
const dropMetadataProvider: Migration = {
  from: 1,
  to: 2,
  migrate: (data) => ({
    ...data,
    sources: Object.fromEntries(
      Object.entries(data.sources).map(([id, source]) => {
        if (!("metadataProvider" in source)) return [id, source];
        const rest: Record<string, unknown> = { ...source };
        delete rest["metadataProvider"];
        return [id, rest];
      }),
    ),
  }),
};

/** Version 3 (F12): Settings gain `pileSorts`, empty, so every Pile is in its Initial order. */
const addPileSorts: Migration = {
  from: 2,
  to: 3,
  migrate: (data) => ({
    ...data,
    settings: { pileSorts: {}, ...data.settings },
  }),
};

/**
 * Version 4 (I3a, §5.7): Sources gain `includePrices`, on for the Steam wishlist and off for every other
 * kind, and Boards `showPrices`, on. The Store country stays missing: the web app fills it from the
 * browser's locale, which core can't read.
 */
const addPrices: Migration = {
  from: 3,
  to: 4,
  migrate: (data) => ({
    ...data,
    sources: mapRecords(data.sources, (source) => ({
      includePrices: (source as { kind?: unknown }).kind === "steam-wishlist",
      ...source,
    })),
    boards: mapRecords(data.boards, (board) => ({
      showPrices: true,
      ...board,
    })),
  }),
};

function mapRecords(
  records: Readonly<Record<string, object>> | undefined,
  change: (record: object) => object,
): Record<string, object> {
  return Object.fromEntries(
    Object.entries(records ?? {}).map(([id, record]) => [id, change(record)]),
  );
}

/** Version 5 (I5, §5.5.1): Settings gain `typeMappings`, empty. */
const addTypeMappings: Migration = {
  from: 4,
  to: 5,
  migrate: (data) => ({
    ...data,
    settings: { typeMappings: {}, ...data.settings },
  }),
};

/**
 * Version 6 (G3, ADR 0006): Sources lose `mergeDuplicates`, since Duplicates are never merged; they
 * share their placement instead (§5.6).
 */
const dropMergeDuplicates: Migration = {
  from: 5,
  to: 6,
  migrate: (data) => ({
    ...data,
    sources: mapRecords(data.sources, (source) => {
      if (!("mergeDuplicates" in source)) return source;
      const rest: Record<string, unknown> = { ...source };
      delete rest["mergeDuplicates"];
      return rest;
    }),
  }),
};

/**
 * Version 7 (F16, §5.5.3): a film added by hand from an IMDb or Letterboxd link, and still bare, takes its
 * preview from its catalog entry, as one added today does. One from before I13 has no Type, so it gets
 * `film`. An Item with a preview, a manual one included, or from a Source, stays as it is.
 */
const showCatalogOfBareFilmLinks: Migration = {
  from: 6,
  to: 7,
  migrate: (data) => showCatalogOfBareLinks(data, "film"),
};

/**
 * Gives every bare Item, added by hand from a link that shows its catalog entry's preview, that mode and the
 * link's Type, when the Type is `type`.
 */
function showCatalogOfBareLinks(data: StoredData, type: ItemType): StoredData {
  return {
    ...data,
    items: mapRecords(data.items, (record) => {
      const item = record as Partial<Item>;
      return item.metadataMode === "target" &&
        item.preview === undefined &&
        item.manualPreview === undefined &&
        (item.origins ?? []).length === 0 &&
        (item.type ?? type) === type &&
        item.targetUrl !== undefined &&
        handAddedMetadataMode(item.targetUrl) === "catalog" &&
        typeOfUrl(item.targetUrl) === type
        ? { ...item, type, metadataMode: "catalog" }
        : record;
    }),
  };
}

/**
 * Version 8 (F17, §5.2): a member's review link, `letterboxd.com/<member>/film/<slug>/`, now names its film, so
 * one added by hand and still bare takes its preview from its catalog entry, by the rule of version 7.
 */
const showCatalogOfBareReviewLinks: Migration = {
  from: 7,
  to: 8,
  migrate: showCatalogOfBareFilmLinks.migrate,
};

/**
 * Version 9 (C1, §3.2): a Board's `listIds` become its `columns`, one List per Column in the same order,
 * so every Board looks as before. A migration has no source of ids, so a Column's id is its List's id
 * with `COLUMN_ID_SUFFIX`: unique across Boards as List ids are, and never equal to a generated id,
 * which has no `.`.
 */
const listsIntoColumns: Migration = {
  from: 8,
  to: 9,
  migrate: (data) => ({
    ...data,
    boards: mapRecords(data.boards, (record) => {
      if (!("listIds" in record)) return record;
      const { listIds, ...board } = record as { listIds: unknown };
      return {
        ...board,
        columns: Array.isArray(listIds)
          ? listIds.map((id: unknown) => ({
              id: `${String(id)}${COLUMN_ID_SUFFIX}`,
              listIds: [id],
            }))
          : listIds,
      };
    }),
  }),
};

/** What version 9 appends to a List's id to make the id of the Column it migrates into. */
export const COLUMN_ID_SUFFIX = ".column";

/** Version 10 (U20, §4.6): Settings gain `pilesPanelOrder`, empty, so the Piles stay in their old order. */
const addPilesPanelOrder: Migration = {
  from: 9,
  to: 10,
  migrate: (data) => ({
    ...data,
    settings: { pilesPanelOrder: [], ...data.settings },
  }),
};

/** Version 11 (U22, §7.7): Settings gain `pileColors`, empty, so no Pile has a colour. */
const addPileColors: Migration = {
  from: 10,
  to: 11,
  migrate: (data) => ({
    ...data,
    settings: { pileColors: {}, ...data.settings },
  }),
};

/** Version 12 (V7, §10.3): Settings gain `pileFilters`, empty, so no Pile hides anything. */
const addPileFilters: Migration = {
  from: 11,
  to: 12,
  migrate: (data) => ({
    ...data,
    settings: { pileFilters: {}, ...data.settings },
  }),
};

/**
 * Version 13 (K2, §5.5.3): a Goodreads book link added by hand, and still bare as Goodreads refuses to be
 * read, takes its preview from its catalog entry, by the rule of version 7.
 */
const showCatalogOfBareGoodreadsLinks: Migration = {
  from: 12,
  to: 13,
  migrate: (data) => showCatalogOfBareLinks(data, "book"),
};

/**
 * Version 14 (L1, §3.4): a Board may hold several Cards of one Item. No data changes. The version is
 * raised because an older app takes such a Board for damage, and now says that the data is newer.
 */
const allowRepeatedCards: Migration = {
  from: 13,
  to: 14,
  migrate: (data) => data,
};

/**
 * Version 15 (B19, §4.9): the Own piles the user makes, none yet. An Item says which Own pile holds it, where
 * it said only whether My pile does.
 */
const addOwnPiles: Migration = {
  from: 14,
  to: 15,
  migrate: (data) => ({
    ...data,
    piles: {},
    items: mapRecords(data.items, (item) => {
      const { inMyPile, ...rest } = item as { inMyPile?: unknown };
      return inMyPile === true ? { ...rest, ownPileId: MY_PILE_ID } : rest;
    }),
  }),
};

/** The shape of `State` today. A change to it raises `version` and adds a migration. */
export const currentSchema: Schema = {
  version: 15,
  migrations: [
    dropMetadataProvider,
    addPileSorts,
    addPrices,
    addTypeMappings,
    dropMergeDuplicates,
    showCatalogOfBareFilmLinks,
    showCatalogOfBareReviewLinks,
    listsIntoColumns,
    addPilesPanelOrder,
    addPileColors,
    addPileFilters,
    showCatalogOfBareGoodreadsLinks,
    allowRepeatedCards,
    addOwnPiles,
  ],
};

/** The data was written by a newer version of sortpile, so this one must not touch it. */
export class NewerSchemaError extends Error {
  readonly found: number;
  readonly supported: number;

  constructor(found: number, supported: number) {
    super(
      `The data has schema version ${found}, newer than the ${supported} this version of sortpile reads.`,
    );
    this.name = "NewerSchemaError";
    this.found = found;
    this.supported = supported;
  }
}

/** Brings data of version `from` up to the schema's version, one migration at a time. */
export function migrate(
  data: StoredData,
  from: number,
  schema: Schema = currentSchema,
): StoredData {
  if (from > schema.version) throw new NewerSchemaError(from, schema.version);
  let version = from;
  let migrated = data;
  while (version < schema.version) {
    const step = schema.migrations.find((m) => m.from === version);
    if (step === undefined || step.to <= version) {
      throw new Error(`No migration leads on from schema version ${version}.`);
    }
    migrated = step.migrate(migrated);
    version = step.to;
  }
  return migrated;
}
