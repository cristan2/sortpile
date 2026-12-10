// Refresh by upload (§4.4): one Letterboxd export ZIP refreshes every Letterboxd Source of its user whose
// file is in it.
import type { Id, Source, SourceKind, State } from "@sortpile/core";
import type { FileRefresh } from "../../state/session.ts";
import {
  exportChoices,
  LETTERBOXD_CONFIG,
  letterboxdRows,
  type LetterboxdChoice,
  type LetterboxdExport,
} from "./export.ts";

const letterboxdKinds: ReadonlySet<SourceKind> = new Set([
  "letterboxd-zip",
  "letterboxd-diary",
]);

/**
 * Whether a Source comes from a Letterboxd export, so an uploaded ZIP refreshes it in full: the only
 * refresh of a watchlist or list, and the diary's besides its RSS top-up (§4.3, §4.4).
 */
export function isLetterboxdSource(source: Pick<Source, "kind">): boolean {
  return letterboxdKinds.has(source.kind);
}

/** Letterboxd answers a username in any case (F1), so two spellings are one member. */
function sameUser(a: string | undefined, b: string): boolean {
  return a !== undefined && a.toLowerCase() === b.toLowerCase();
}

function usernameOf(source: Source): string | undefined {
  return source.config[LETTERBOXD_CONFIG.username];
}

/** What an upload does, and whether the export is of the member of the Source it was uploaded to. */
export interface ExportRefresh extends FileRefresh {
  readonly accepted: boolean;
}

/**
 * What uploading `exp` to the Pile of `sourceId` does. An export of another member is refused, on that
 * Source alone. Otherwise every Letterboxd Source of the member is refreshed, and one whose file the
 * export lacks keeps its Pile and gets the error.
 */
export function planExportRefresh(
  state: State,
  sourceId: Id,
  exp: LetterboxdExport,
): ExportRefresh {
  const source = state.sources[sourceId];
  if (source === undefined || !isLetterboxdSource(source))
    return { refreshes: [], errors: [], accepted: false };
  const owner = usernameOf(source);
  if (!sameUser(owner, exp.username))
    return {
      accepted: false,
      refreshes: [],
      errors: [
        {
          sourceId,
          message: `This export belongs to ${exp.username}, not ${owner ?? "this Source's member"}. Upload ${owner === undefined ? "their" : `${owner}'s`} export to refresh this Source.`,
        },
      ],
    };
  const refreshes: FileRefresh["refreshes"][number][] = [];
  const errors: FileRefresh["errors"][number][] = [];
  for (const other of Object.values(state.sources)) {
    if (
      !isLetterboxdSource(other) ||
      !sameUser(usernameOf(other), exp.username)
    )
      continue;
    try {
      refreshes.push({
        sourceId: other.id,
        rows: letterboxdRows(other.kind, other.config, exp),
      });
    } catch (error) {
      errors.push({
        sourceId: other.id,
        message: error instanceof Error ? error.message : String(error),
      });
    }
  }
  return { refreshes, errors, accepted: true };
}

/** The files of an export that aren't a Source of its member yet. */
export function newChoices(
  state: State,
  exp: LetterboxdExport,
): LetterboxdChoice[] {
  const taken = new Set(
    Object.values(state.sources)
      .filter(
        (source) =>
          isLetterboxdSource(source) &&
          sameUser(usernameOf(source), exp.username),
      )
      .map((source) => source.config[LETTERBOXD_CONFIG.file]),
  );
  return exportChoices(exp).filter(
    (choice) => !taken.has(choice.config[LETTERBOXD_CONFIG.file]),
  );
}
