import type { Source, SourceKind, SourceRow } from "@sortpile/core";
import type { SourceAdapter } from "./adapter.ts";
import { fakeAdapter } from "./fake.ts";
import { steamLibraryAdapter } from "./steamLibrary.ts";
import { steamWishlistAdapter } from "./steamWishlist.ts";

/** The Source kinds this build can add and refresh. The `fake` kind exists in development only. */
export const sourceAdapters: readonly SourceAdapter[] = import.meta.env.DEV
  ? [steamWishlistAdapter, steamLibraryAdapter, fakeAdapter]
  : [steamWishlistAdapter, steamLibraryAdapter];

export function adapterFor(kind: SourceKind): SourceAdapter | undefined {
  return sourceAdapters.find((adapter) => adapter.kind === kind);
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
