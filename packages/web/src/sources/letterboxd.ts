// The Letterboxd Sources (§6): `letterboxd-zip` (the watchlist and lists) and `letterboxd-diary`, both
// read from the export ZIP in the browser. Their Pile refreshes only from an uploaded ZIP (§4.4).
import type { Source, SourceKind } from "@sortpile/core";
import type { SourceAdapter } from "./adapter.ts";
import { letterboxdSourceName } from "./letterboxd/export.ts";

/** Why a Letterboxd Source can't be fetched: its rows come only from an uploaded export. */
export const NEEDS_UPLOAD =
  "Upload a newer Letterboxd export ZIP with this Pile's refresh button.";

function letterboxdAdapter(kind: SourceKind, label: string): SourceAdapter {
  return {
    kind,
    label,
    fields: [],
    itemType: "film",
    sharedMetadata: true,
    upload: true,
    defaultName: (config: Source["config"]) =>
      letterboxdSourceName(kind, config),
    fetch: () => Promise.reject(new Error(NEEDS_UPLOAD)),
  };
}

/** Offered in the Add Source dialog, where one ZIP adds the watchlist, the diary and lists at once. */
export const letterboxdZipAdapter = letterboxdAdapter(
  "letterboxd-zip",
  "Letterboxd export (ZIP)",
);

/** Added by the same dialog as `letterboxdZipAdapter`, never chosen on its own. */
export const letterboxdDiaryAdapter = letterboxdAdapter(
  "letterboxd-diary",
  "Letterboxd diary",
);
