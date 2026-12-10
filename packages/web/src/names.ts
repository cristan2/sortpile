import type { Catalog, ItemType } from "@sortpile/core";

/** What a Board name or List title shows as. A blank one (e.g. from an old Backup) still needs a label. */
export function displayName(name: string): string {
  return name.trim() === "" ? "Untitled" : name;
}

/** The names of the Types (§5.5.1), and of `mixed` for a Source. */
export const typeLabels: Readonly<Record<ItemType | "mixed", string>> = {
  game: "Game",
  film: "Film",
  book: "Book",
  product: "Product",
  other: "Other",
  mixed: "Mixed (from each URL)",
};

/** The names of the Catalogs (§5.5.2). */
export const catalogLabels: Readonly<Record<Catalog, string>> = {
  igdb: "IGDB",
  tmdb: "TMDB",
};
