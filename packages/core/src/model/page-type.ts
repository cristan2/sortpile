import type { ItemType } from "./types.ts";

/**
 * The JSON-LD types of a page that give an Item its Type (§5.5.1). The names are schema.org's, without
 * a prefix, and compared as they are written.
 */
export const PAGE_TYPE_TABLE: Readonly<Record<string, ItemType>> = {
  Product: "product",
  ProductGroup: "product",
  IndividualProduct: "product",
  VideoGame: "game",
  VideoGameSeries: "game",
  Movie: "film",
  Book: "book",
};

/**
 * The Type a page's JSON-LD type gives: from the fixed table first, then from the owner's own mappings
 * (`Settings.typeMappings`), or undefined when it is in neither.
 */
export function typeOfPage(
  pageType: string,
  mappings: Readonly<Record<string, ItemType>>,
): ItemType | undefined {
  if (Object.hasOwn(PAGE_TYPE_TABLE, pageType))
    return PAGE_TYPE_TABLE[pageType];
  return Object.hasOwn(mappings, pageType) ? mappings[pageType] : undefined;
}
