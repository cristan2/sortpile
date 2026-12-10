// An Item's Type and metadata mode (SPEC §5.4, §5.5.3): the import options a Source gives it, and the
// overrides of the Item editor.
import { typeOfUrl } from "../model/catalog.ts";
import { metadataUrl } from "../model/item.ts";
import type {
  Item,
  ItemContent,
  ItemType,
  MetadataMode,
  Source,
} from "../model/types.ts";
import { OperationError } from "./errors.ts";
import { omit } from "./helpers.ts";

/** What a Source's import options give an Item with this content. */
export interface ImportedOptions {
  readonly type: ItemType | undefined;
  readonly metadataMode: MetadataMode;
}

/**
 * The import options a Source gives an Item (§5.5.3): the Source's Type, or for a `mixed` Source the Type
 * its URL implies; and `metadataMode = catalog` when the Source uses shared metadata. That mode holds
 * before any catalog entry arrives: until one does, the Metadata URL falls back to the Target URL, so a
 * match changes the preview without rewriting the mode. A Plain-text Item has no Metadata URL, so it
 * stays `target`.
 */
export function importedOptions(
  source: Source,
  content: ItemContent,
): ImportedOptions {
  const type =
    source.type !== "mixed"
      ? source.type
      : content.targetUrl === undefined
        ? undefined
        : typeOfUrl(content.targetUrl);
  return {
    type,
    metadataMode:
      source.useSharedMetadata && content.targetUrl !== undefined
        ? "catalog"
        : "target",
  };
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

/** The Item without an optional field. `omit` loses which of text and Target URL an Item has; neither key is either. */
function without(item: Item, key: "type" | "preview"): Item {
  return omit(item, key) as Item;
}

/** The Item with a Source's import options (§5.5.3), for "apply import options to all Items". */
export function withImportedOptions(item: Item, source: Source): Item {
  const { type, metadataMode } = importedOptions(source, item);
  return withMetadataMode(withType(item, type), metadataMode);
}
