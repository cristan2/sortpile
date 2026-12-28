import type { Source, SourceKind, SourceRow } from "@sortpile/core";
import type { FetchOperation, SourceAdapter } from "./adapter.ts";
import { fakeAdapter } from "./fake.ts";
import { goodreadsAdapter } from "./goodreads.ts";
import { gogLibraryAdapter, gogWishlistAdapter } from "./gog.ts";
import { imdbAdapter } from "./imdb.ts";
import { letterboxdDiaryAdapter, letterboxdZipAdapter } from "./letterboxd.ts";
import { openLibraryAdapter } from "./openLibrary.ts";
import { steamLibraryAdapter } from "./steamLibrary.ts";
import { steamWishlistAdapter } from "./steamWishlist.ts";
import { textFileAdapter } from "./textFile.ts";

/** The Source kinds the Add Source dialog offers. The `fake` kind exists in development only. */
export const sourceAdapters: readonly SourceAdapter[] = import.meta.env.DEV
  ? [
      steamWishlistAdapter,
      steamLibraryAdapter,
      gogWishlistAdapter,
      gogLibraryAdapter,
      letterboxdZipAdapter,
      imdbAdapter,
      goodreadsAdapter,
      openLibraryAdapter,
      textFileAdapter,
      fakeAdapter,
    ]
  : [
      steamWishlistAdapter,
      steamLibraryAdapter,
      gogWishlistAdapter,
      gogLibraryAdapter,
      letterboxdZipAdapter,
      imdbAdapter,
      goodreadsAdapter,
      openLibraryAdapter,
      textFileAdapter,
    ];

/** Every kind this build can refresh: those offered, and the diary, which the Letterboxd choice adds. */
const allAdapters: readonly SourceAdapter[] = [
  ...sourceAdapters,
  letterboxdDiaryAdapter,
];

export function adapterFor(kind: SourceKind): SourceAdapter | undefined {
  return allAdapters.find((adapter) => adapter.kind === kind);
}

/** Whether a Source refreshes only from an uploaded file, so "Refresh all" and automatic refresh skip it. */
export function needsUpload(source: Pick<Source, "kind">): boolean {
  return adapterFor(source.kind)?.upload === true;
}

/**
 * What a fetch of a Source applies (§4.3): a top-up for a Source whose fetch holds only its latest
 * entries, otherwise a full refresh.
 */
export function fetchOperation(source: Pick<Source, "kind">): FetchOperation {
  return adapterFor(source.kind)?.topUp === true
    ? "topUpSource"
    : "refreshSource";
}

/** Fetches a Source's rows with its kind's adapter. */
export function fetchRows(source: Source): Promise<SourceRow[]> {
  const adapter = adapterFor(source.kind);
  if (adapter === undefined)
    return Promise.reject(
      new Error("This kind of Source can't be refreshed in this version."),
    );
  return adapter.fetch(source.config);
}
