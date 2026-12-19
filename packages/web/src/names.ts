import type { CardColorPreset, Catalog, ItemType } from "@sortpile/core";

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

/** The names of the Card colour presets (§7.7), each swatch's accessible name. */
export const cardColorLabels: Readonly<Record<CardColorPreset, string>> = {
  gray: "Gray",
  red: "Red",
  orange: "Orange",
  yellow: "Yellow",
  green: "Green",
  teal: "Teal",
  blue: "Blue",
  purple: "Purple",
};
