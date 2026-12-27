import type { Source, SourceRow } from "@sortpile/core";
import type { FileRefresh, SourceRefresh } from "../state/session.ts";

/**
 * What a file does to `sources` (§4.4), each read with `rowsOf`: it refreshes them, and one for which `rowsOf`
 * throws keeps its Pile and gets the message.
 */
export function planRefreshes(
  sources: readonly Source[],
  rowsOf: (source: Source) => readonly SourceRow[],
): FileRefresh {
  const refreshes: SourceRefresh[] = [];
  const errors: FileRefresh["errors"][number][] = [];
  for (const source of sources) {
    try {
      refreshes.push({ sourceId: source.id, rows: rowsOf(source) });
    } catch (error) {
      errors.push({
        sourceId: source.id,
        message: error instanceof Error ? error.message : String(error),
      });
    }
  }
  return { refreshes, errors };
}
