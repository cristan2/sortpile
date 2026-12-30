import type { CardColorPreset, Catalog, ItemType } from "@sortpile/core";

/** What a Board name or List title shows as. A blank one (e.g. from an old Backup) still needs a label. */
export function displayName(name: string): string {
  return name.trim() === "" ? "Untitled" : name;
}

/** "1 Card", "2 Cards". */
export function countOf(count: number, noun: string): string {
  return `${count} ${noun}${count === 1 ? "" : "s"}`;
}

/** "1 Pile", "2 Piles". */
export function pileCount(count: number): string {
  return countOf(count, "Pile");
}

/** The name of the Board a first run starts on (§3.1). */
export const STARTER_BOARD_NAME = "My first board (click to rename me)";

/** The title of the starter Board's one List (§3.1). */
export const STARTER_LIST_TITLE = "My first list (click to rename me)";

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
  openlibrary: "Open Library",
};

/** The names of the Card colour presets (§7.7), each swatch's accessible name. */
export const cardColorNames: Readonly<Record<CardColorPreset, string>> = {
  gray: "Gray",
  red: "Red",
  orange: "Orange",
  yellow: "Yellow",
  green: "Green",
  teal: "Teal",
  blue: "Blue",
  purple: "Purple",
};
