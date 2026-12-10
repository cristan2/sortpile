// Unzipping a Letterboxd export in the browser (§6): only its CSV files, decoded as UTF-8.
import { unzipSync } from "fflate";
import { NOT_AN_EXPORT, type ExportFiles } from "./export.ts";

/** The CSV files of a ZIP, by path, as text. Throws `NOT_AN_EXPORT` when the bytes aren't a ZIP. */
export function unzipCsvFiles(bytes: Uint8Array): ExportFiles {
  let entries: Record<string, Uint8Array>;
  try {
    entries = unzipSync(bytes, {
      filter: (file) => file.name.toLowerCase().endsWith(".csv"),
    });
  } catch {
    throw new Error(NOT_AN_EXPORT);
  }
  const decoder = new TextDecoder();
  return new Map(
    Object.entries(entries).map(([path, data]) => [
      path.replace(/^\/+/, ""),
      decoder.decode(data),
    ]),
  );
}
