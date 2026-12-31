import type { ItemType } from "./types.ts";

/** The names of the Types (§5.5.1), and of `mixed` for a Source. */
export const typeLabels: Readonly<Record<ItemType | "mixed", string>> = {
  game: "Game",
  film: "Film",
  book: "Book",
  product: "Product",
  other: "Other",
  mixed: "Mixed (from each URL)",
};
