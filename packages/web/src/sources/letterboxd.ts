// The Letterboxd Sources (§6): `letterboxd-zip` (the watchlist and lists) and `letterboxd-diary`, both
// read from the export ZIP in the browser. A watchlist or list refreshes only from an uploaded ZIP
// (§4.4); the diary also tops up from the member's RSS feed, through the server (§4.3).
import {
  LETTERBOXD_DIARY_PATH,
  type LetterboxdDiaryResponse,
  type Source,
  type SourceKind,
} from "@sortpile/core";
import type { SourceAdapter } from "./adapter.ts";
import {
  LETTERBOXD_CONFIG,
  letterboxdSourceName,
} from "./letterboxd/export.ts";
import { feedRows } from "./letterboxd/feed.ts";
import { letterboxdFile } from "./letterboxd/file.ts";
import { getJson } from "./steamProfile.ts";

/** Why a Letterboxd Source can't be fetched: its rows come only from an uploaded export. */
export const NEEDS_UPLOAD =
  "Upload a newer Letterboxd export ZIP from this Pile's menu.";

function letterboxdAdapter(
  kind: SourceKind,
  texts: Pick<SourceAdapter, "label" | "about" | "refreshes">,
): SourceAdapter {
  return {
    kind,
    ...texts,
    fields: [],
    itemType: "film",
    sharedMetadata: true,
    upload: true,
    file: letterboxdFile,
    describe: (config) => ({
      label: "Letterboxd member",
      value: config[LETTERBOXD_CONFIG.username] ?? "unknown",
    }),
    defaultName: (config: Source["config"]) =>
      letterboxdSourceName(kind, config),
    fetch: () => Promise.reject(new Error(NEEDS_UPLOAD)),
  };
}

/** Offered in the Add pile dialog, where one ZIP adds the watchlist, the diary and lists at once. */
export const letterboxdZipAdapter = letterboxdAdapter("letterboxd-zip", {
  label: "Letterboxd export (ZIP)",
  about:
    "Imports your watchlist, diary and lists, with your ratings, likes and diary tags.",
  refreshes:
    "Refreshes only when you upload a newer ZIP file from a Pile's menu. The diary's Pile can also fetch its latest entries.",
});

/**
 * The diary (§6). Added by the same dialog as `letterboxdZipAdapter`, never chosen on its own. Its fetch
 * reads the member's RSS feed, which holds only the latest entries, so it tops the Pile up; an uploaded
 * ZIP still refreshes it in full. `fetchFn` is replaceable in tests.
 */
export function createLetterboxdDiaryAdapter(
  fetchFn: typeof fetch = (...args) => fetch(...args),
): SourceAdapter {
  return {
    ...letterboxdAdapter("letterboxd-diary", {
      label: "Letterboxd diary",
      about:
        "Holds the films you watched, with your ratings, likes and diary tags.",
      refreshes:
        "Fetches its latest entries from its Pile's menu, or by itself if you turn that on below. A newer ZIP file refreshes all of it.",
    }),
    upload: false,
    topUp: true,
    async fetch(config) {
      const user = config[LETTERBOXD_CONFIG.username] ?? "";
      return feedRows(
        (
          await getJson<LetterboxdDiaryResponse>(
            fetchFn,
            LETTERBOXD_DIARY_PATH,
            { user },
          )
        ).items,
      );
    },
  };
}

export const letterboxdDiaryAdapter = createLetterboxdDiaryAdapter();
