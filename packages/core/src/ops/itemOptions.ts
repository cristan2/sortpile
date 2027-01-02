// An Item's Type and metadata mode (SPEC §5.4, §5.5.3): the options its Source or Own pile gives it, and the
// overrides of the Item editor.
import { handAddedMetadataMode, typeOfUrl } from "../model/catalog.ts";
import { isUrl, metadataUrl } from "../model/item.ts";
import type {
  Item,
  ItemContent,
  ItemType,
  ManualPreview,
  MetadataMode,
  OwnPile,
  Price,
  Source,
  SourceKind,
  Timestamp,
} from "../model/types.ts";
import { isCompletionTime } from "../model/completion-time.ts";
import { isCurrencyCode, isMinorAmount } from "../model/price.ts";
import { OperationError } from "./errors.ts";
import { omit } from "./helpers.ts";

/** What the options of a Source or an Own pile give an Item with its content. */
export interface ImportedOptions {
  readonly type: ItemType | undefined;
  readonly metadataMode: MetadataMode;
}

/**
 * The Source kinds whose links the user wrote down, so each takes the mode it would if added by hand, and the
 * Source's Type is only for what its links don't say (§5.5.3).
 */
const KINDS_OF_HAND_WRITTEN_LINKS: ReadonlySet<SourceKind> = new Set([
  "text-file",
]);

/**
 * The import options a Source gives an Item (§5.5.3): the Source's Type, or for a `mixed` Source the Type
 * its URL implies, which also comes first for links the user wrote down; and `metadataMode = catalog` when
 * the Source uses shared metadata. That mode holds before any catalog entry arrives: until one does, the Metadata URL falls back to the Target URL, so a
 * match changes the preview without rewriting the mode. A Plain-text Item has no Metadata URL, so it
 * stays `target`. Without shared metadata, the film and Goodreads links of a text file still take
 * `catalog`, as the same links added by hand do.
 */
export function importedOptions(
  source: Source,
  content: ItemContent,
): ImportedOptions {
  const sourceType = source.type === "mixed" ? undefined : source.type;
  if (KINDS_OF_HAND_WRITTEN_LINKS.has(source.kind))
    return handAddedOptions(sourceType, source.useSharedMetadata, content);
  return {
    type: sourceType ?? typeOfContent(content),
    metadataMode:
      source.useSharedMetadata && content.targetUrl !== undefined
        ? "catalog"
        : "target",
  };
}

/**
 * What an Item added by hand gets in an Own pile (§5.5.3): the Type its URL implies, or else the Pile's, and
 * `metadataMode = catalog` as a text file's links take it. My pile has no record, and so no options.
 */
export function ownPileOptions(
  pile: OwnPile | undefined,
  content: ItemContent,
): ImportedOptions {
  return handAddedOptions(
    pile?.type,
    pile?.useSharedMetadata === true,
    content,
  );
}

/** The options of an Item the user wrote down, where `type` is only for what its link doesn't say. */
function handAddedOptions(
  type: ItemType | undefined,
  useSharedMetadata: boolean,
  content: ItemContent,
): ImportedOptions {
  return {
    type: typeOfContent(content) ?? type,
    metadataMode:
      useSharedMetadata && content.targetUrl !== undefined
        ? "catalog"
        : handAddedMetadataMode(content.targetUrl),
  };
}

function typeOfContent({ targetUrl }: ItemContent): ItemType | undefined {
  return targetUrl === undefined ? undefined : typeOfUrl(targetUrl);
}

/** The Item with its own Type, or none. */
export function withType(item: Item, type: ItemType | undefined): Item {
  if (item.type === type) return item;
  return type === undefined ? without(item, "type") : { ...item, type };
}

/**
 * The Item with another metadata mode. When that moves its Metadata URL, the preview goes, as it belongs
 * to the old URL: the preview loader then fetches the new one, and undo puts the old record back. The
 * provider tags stay until the new preview replaces them. Throws for a mode the Item can't take.
 */
export function withMetadataMode(item: Item, mode: MetadataMode): Item {
  if (item.metadataMode === mode) return item;
  if (item.text !== undefined) {
    throw new OperationError(
      "invalid",
      "A Plain-text Item has no Metadata URL to choose.",
    );
  }
  if (mode === "custom" && item.customMetadataUrl === undefined) {
    throw new OperationError(
      "invalid",
      "A custom metadata mode needs a custom Metadata URL.",
    );
  }
  const next: Item = { ...item, metadataMode: mode };
  return metadataUrl(next) === metadataUrl(item)
    ? next
    : without(next, "preview");
}

/**
 * The Item with a custom Metadata URL (§5.4). While its mode is `custom`, the URL is the Metadata URL, so
 * a new one drops the old preview, as with a mode change. Throws for a Plain-text Item or a URL that
 * isn't `http(s)`.
 */
export function withCustomMetadataUrl(item: Item, url: string): Item {
  if (item.text !== undefined) {
    throw new OperationError(
      "invalid",
      "A Plain-text Item has no Metadata URL to choose.",
    );
  }
  if (!isUrl(url)) {
    throw new OperationError(
      "invalid",
      "A custom Metadata URL starts with http:// or https://.",
    );
  }
  if (item.customMetadataUrl === url) return item;
  const next: Item = { ...item, customMetadataUrl: url };
  return metadataUrl(next) === metadataUrl(item)
    ? next
    : without(next, "preview");
}

/** The Item with a manual preview (§5.1), or none. A manual preview wins over `preview`, which it leaves alone. */
export function withManualPreview(
  item: Item,
  manualPreview: ManualPreview | undefined,
): Item {
  if (manualPreview === undefined) {
    return item.manualPreview === undefined
      ? item
      : (omit(item, "manualPreview") as Item);
  }
  return { ...item, manualPreview };
}

/** A Manual price as the Item editor gives it (§5.7.4): `fetchedAt` is set when it is applied. */
export type NewManualPrice = Omit<Price, "fetchedAt">;

/**
 * The Item with a Manual price typed at `now` (§5.7.4), or none. It wins over `preview.price`, which it
 * leaves alone. Throws for an amount that isn't whole minor units or a currency that isn't an ISO 4217 code.
 */
export function withManualPrice(
  item: Item,
  manualPrice: NewManualPrice | undefined,
  now: Timestamp,
): Item {
  if (manualPrice === undefined) {
    return item.manualPrice === undefined
      ? item
      : (omit(item, "manualPrice") as Item);
  }
  const { amount, currency, originalAmount } = manualPrice;
  if (
    !isMinorAmount(amount) ||
    (originalAmount !== undefined && !isMinorAmount(originalAmount))
  ) {
    throw new OperationError(
      "invalid",
      "A price is a whole, non-negative number of minor units.",
    );
  }
  if (!isCurrencyCode(currency)) {
    throw new OperationError(
      "invalid",
      "A price's currency is a three-letter ISO 4217 code, such as EUR.",
    );
  }
  return {
    ...item,
    manualPrice: {
      amount,
      currency,
      ...(originalAmount === undefined ? {} : { originalAmount }),
      fetchedAt: now,
    },
  };
}

/**
 * The Item with a Manual completion time in seconds (§5.8), or none. It wins over the fetched ones, which it
 * leaves alone. Throws for one that isn't a whole number of seconds above zero.
 */
export function withManualCompletionTime(
  item: Item,
  seconds: number | undefined,
): Item {
  if (item.manualCompletionTime === seconds) return item;
  if (seconds === undefined) return omit(item, "manualCompletionTime") as Item;
  if (!isCompletionTime(seconds)) {
    throw new OperationError(
      "invalid",
      "A completion time is a whole number of seconds above zero.",
    );
  }
  return { ...item, manualCompletionTime: seconds };
}

/** The Source kinds whose Items have no Price. */
const KINDS_WITHOUT_PRICES: ReadonlySet<SourceKind> = new Set([
  "letterboxd-zip",
  "letterboxd-diary",
  "goodreads-csv",
  "imdb-csv",
  "openlibrary-shelf",
]);

/**
 * Whether a kind of Source offers "Include prices" (§5.7.5). The Letterboxd kinds, Goodreads, Open Library
 * and IMDb don't: films and books there have no Price.
 */
export function offersIncludePrices(kind: SourceKind): boolean {
  return !KINDS_WITHOUT_PRICES.has(kind);
}

/** "Include prices" for a new Source of this kind (§5.7.5): on for the Steam and GOG wishlists only. */
export function defaultIncludePrices(kind: SourceKind): boolean {
  return kind === "steam-wishlist" || kind === "gog-wishlist";
}

/** The Item without an optional field. `omit` loses which of text and Target URL an Item has; neither key is either. */
function without(item: Item, key: "type" | "preview"): Item {
  return omit(item, key) as Item;
}

/** The Item with the options its Source or Own pile gives it (§5.5.3), for "apply to all Items". */
export function withImportedOptions(
  item: Item,
  { type, metadataMode }: ImportedOptions,
): Item {
  return withMetadataMode(withType(item, type), metadataMode);
}
