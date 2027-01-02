// A profile link's inspection (SPEC §16.2.2): the server's own Source code run for each of its kinds with
// a recorder on. What it reads is user data: it is answered, and never kept or logged (ADR 0002).
import {
  gogGameUrl,
  gogPackGameUrl,
  gogPackSlugs,
  MAX_INSPECTION_ROWS,
  openLibraryEntry,
  openLibraryShelfOfPath,
  profileUrlOf,
  steamAppUrl,
  type GogGame,
  type Inspection,
  type InspectionRouting,
  type SourceKind,
  type SourceKindInspection,
  type SourceRowInspection,
} from "@sortpile/core";
import { SourceError } from "../sources/errors.ts";
import type { GogSources } from "../sources/gog.ts";
import type { LetterboxdSources } from "../sources/letterboxd.ts";
import type { OpenLibrarySources } from "../sources/open-library.ts";
import type { SteamSources } from "../sources/steam.ts";
import { challengeVerdict } from "./challenge.ts";
import { withRecorder, withSourceKind, type Recorder } from "./recorder.ts";

export interface SourceServices {
  readonly steam: SteamSources;
  readonly letterboxd: LetterboxdSources;
  readonly gog: GogSources;
  readonly openLibrary: OpenLibrarySources;
}

/** What a Letterboxd list or watchlist link answers: nothing of it is fetched (ADR 0004). */
export const LETTERBOXD_EXPORT_ONLY =
  "Letterboxd lists and watchlists are read from the member's export, so nothing is fetched. " +
  'Upload the export ZIP in "+ Add pile…".';

/** What one kind read: its Items, or why it failed. */
type Reading =
  | {
      readonly delivered: number;
      readonly total?: number;
      readonly rows: readonly SourceRowInspection[];
    }
  | { readonly error: string; readonly rows: readonly [] };

/**
 * The failure a Source threw, as the message a Pile would show (§4.7). Only a `SourceError`'s message is
 * one; anything else is a fault in sortpile, and says so.
 */
function failureOf(error: unknown): { error: string; rows: readonly [] } {
  if (error instanceof SourceError) return { error: error.message, rows: [] };
  const message = error instanceof Error ? error.message : String(error);
  return { error: `Unexpected error in sortpile: ${message}`, rows: [] };
}

/** The reading of a delivery: how many came, and the first rows, each with its Item link. */
function reading<T extends object>(
  items: readonly T[],
  itemUrl: (item: T) => string,
  total?: number,
): Reading {
  return {
    delivered: items.length,
    ...(total !== undefined && { total }),
    rows: items.slice(0, MAX_INSPECTION_ROWS).map((item) => ({
      itemUrl: itemUrl(item),
      row: { ...item } as Readonly<Record<string, unknown>>,
    })),
  };
}

/** A GOG delivery's reading: a pack's games each have their own link, as their Items do (§6). */
function gogReading(items: readonly GogGame[], total?: number): Reading {
  const packs = gogPackSlugs(items);
  return reading(
    items,
    ({ slug, productId }) =>
      packs.has(slug) ? gogPackGameUrl(slug, productId) : gogGameUrl(slug),
    total,
  );
}

/**
 * How each of `url`'s kinds reads it. Steam's profile is resolved once, before the first kind that needs
 * it, and its requests name no kind.
 */
async function readerOf(
  url: string,
  kinds: readonly SourceKind[],
  services: SourceServices,
): Promise<(kind: SourceKind) => Promise<Reading>> {
  let steamId = "";
  let unresolved: unknown;
  if (kinds.some((kind) => kind.startsWith("steam-"))) {
    try {
      ({ steamId } = await services.steam.resolve(url));
    } catch (error) {
      unresolved = error;
    }
  }
  return async (kind) => {
    switch (kind) {
      case "steam-wishlist":
      case "steam-library": {
        if (unresolved !== undefined) throw unresolved;
        const { items } =
          kind === "steam-wishlist"
            ? await services.steam.wishlist(steamId)
            : await services.steam.library(steamId);
        return reading<{ appid: number }>(items, ({ appid }) =>
          steamAppUrl(appid),
        );
      }
      case "gog-library":
        return gogReading((await services.gog.library(url)).items);
      case "gog-wishlist": {
        const { items, total } = await services.gog.wishlist(url);
        return gogReading(items, total);
      }
      case "letterboxd-diary": {
        // The member's name is a profile link's first path segment (`sourceKindsOfLink`).
        const user = profileUrlOf(url)?.pathname.split("/").find(Boolean) ?? "";
        const { items } = await services.letterboxd.diary(user);
        return reading(items, (entry) => entry.url);
      }
      case "openlibrary-shelf": {
        const path = profileUrlOf(url)?.pathname.toLowerCase() ?? "";
        const shelf = openLibraryShelfOfPath(path.split("/").filter(Boolean));
        const { items, total } = await services.openLibrary.shelf(
          url,
          shelf ?? "",
        );
        return reading(
          items,
          ({ workId }) => openLibraryEntry(workId).url,
          total,
        );
      }
      case "letterboxd-zip":
        return { error: LETTERBOXD_EXPORT_ONLY, rows: [] };
      default:
        // `sourceKindsOfLink` gives no other kind.
        throw new Error(`No profile link has a ${kind} Source`);
    }
  };
}

/**
 * Inspects the profile link of `routing`: every one of its `sourceKinds`, or only `picked`, one after the other, each as its own
 * section. Everything is redacted before it returns.
 */
export async function inspectSource(
  routing: InspectionRouting,
  picked: SourceKind | undefined,
  services: SourceServices,
  recorder: Recorder,
): Promise<Inspection> {
  const started = performance.now();
  const { url, sourceKinds = [] } = routing;
  const run = picked === undefined ? sourceKinds : [picked];
  const sections = await withRecorder(recorder, async () => {
    const read = await readerOf(url, run, services);
    const sections: SourceKindInspection[] = [];
    for (const kind of run) {
      const section = await withSourceKind(kind, () =>
        read(kind).catch(failureOf),
      );
      sections.push({ kind, ...section });
    }
    return sections;
  });

  const { requests, metadata } = recorder;
  const status = requests.findLast((r) => r.status !== undefined)?.status;
  return recorder.redacted<Inspection>({
    summary: {
      ...(status !== undefined && { status }),
      challenge: challengeVerdict(requests, metadata),
      timeMs: performance.now() - started,
    },
    result: { target: "source", kinds: sections },
    metadata,
    routing,
    requests,
  });
}
