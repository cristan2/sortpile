import { writeStored, type BoardsCopy } from "../store/store.ts";
import { askSortpile } from "./tabs.ts";

/**
 * Copies the names from the open sortpile, for when it isn't open (SPEC §19.4.3). Undefined when none is. The bridge
 * does the same by itself as the user leaves sortpile's tab.
 */
export async function keepBoardsCopy(): Promise<BoardsCopy | undefined> {
  const boardsCopy = await askSortpile({ kind: "boards" });
  if (boardsCopy !== undefined) await writeStored({ boardsCopy });
  return boardsCopy;
}
