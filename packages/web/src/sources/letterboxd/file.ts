// The Letterboxd export ZIP as an uploaded file (§4.4): one export holds the member's watchlist, diary and
// lists, each a Source of its own, and refreshes all of them.
import type { SourceFileReader } from "../adapter.ts";
import { LETTERBOXD_CONFIG, letterboxdRows, readExport } from "./export.ts";
import { newChoices, planExportRefresh } from "./refresh.ts";
import { unzipCsvFiles } from "./zip.ts";

export const letterboxdFile: SourceFileReader = {
  label: "Export ZIP",
  accept: ".zip,application/zip",
  refreshLabel: "Refresh from an export ZIP…",
  async read(file) {
    const exp = readExport(
      unzipCsvFiles(new Uint8Array(await file.arrayBuffer())),
    );
    return {
      holds: "several",
      offeredAs: "letterboxd-zip",
      title: `Add from ${exp.username}'s export`,
      partName: { one: "file", many: "files" },
      newParts: (state) =>
        newChoices(state, exp).map((choice) => ({
          ...choice,
          // The path in the ZIP of the file it reads.
          id: choice.config[LETTERBOXD_CONFIG.file] ?? "",
          rows: () => letterboxdRows(choice.kind, choice.config, exp),
        })),
      refresh: (state, sourceId) => planExportRefresh(state, sourceId, exp),
    };
  },
};
