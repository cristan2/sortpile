// The Wikidata client (SPEC §5.5.4): the TMDB film ids of Letterboxd slugs, from Wikidata's public query
// service. Its faster search API refuses an app after about ten requests, where one query here takes a
// whole batch. Wikidata keeps both sites' ids on a film, so the match is exact and Letterboxd is never read.
import { LETTERBOXD_SLUG } from "@sortpile/core";
import { UncachedError } from "../../cache.ts";
import { recordingFetch } from "../../inspect/recorder.ts";
import { USER_AGENT } from "../../net/safe-fetch.ts";

/** How long one query may take *(default)*: the same small query was measured at 1 to 14 s, and over. */
export const WIKIDATA_TIMEOUT_MS = 30_000;
/** Most slugs in one query *(default)*. */
export const WIKIDATA_MAX_SLUGS = 100;
/** Wikidata's SPARQL endpoint. */
export const WIKIDATA_QUERY_URL = "https://query.wikidata.org/sparql";

/** Wikidata's "Letterboxd film ID" and "TMDB movie ID" properties. */
const LETTERBOXD_PROPERTY = "P6127";
const TMDB_PROPERTY = "P4947";

const TMDB_ID = /^[1-9]\d{0,9}$/;

export interface WikidataClient {
  /**
   * The distinct TMDB film ids Wikidata gives each Letterboxd slug; a slug it doesn't know has no entry.
   * At most `WIKIDATA_MAX_SLUGS` slugs. Every failure is an `UncachedError`.
   */
  tmdbIdsOf(
    slugs: readonly string[],
  ): Promise<ReadonlyMap<string, ReadonlySet<string>>>;
}

export interface WikidataClientOptions {
  /** Replaceable in tests, which replay recorded answers. */
  readonly fetch?: typeof fetch;
}

export function createWikidataClient(
  options: WikidataClientOptions = {},
): WikidataClient {
  // Recorded only while an inspection runs (§16.2).
  const fetchFn = recordingFetch(options.fetch ?? fetch);
  return {
    async tmdbIdsOf(slugs) {
      let response: Response;
      try {
        response = await fetchFn(WIKIDATA_QUERY_URL, {
          method: "POST",
          headers: {
            "user-agent": USER_AGENT,
            accept: "application/sparql-results+json",
          },
          body: new URLSearchParams({ query: sparqlOf(slugs) }),
          signal: AbortSignal.timeout(WIKIDATA_TIMEOUT_MS),
        });
      } catch (error) {
        // The cause (a timeout, a refused or reset connection, a DNS failure) is only in the log: the
        // answer to the person stays the same (F17).
        const cause = (error as { cause?: { code?: unknown } } | null)?.cause;
        console.warn(
          "Wikidata didn't answer:",
          (error as Error | null)?.name,
          typeof cause?.code === "string" ? cause.code : "",
        );
        throw new UncachedError("Wikidata didn't answer. Ask again later");
      }
      if (!response.ok)
        throw new UncachedError(
          `Wikidata answered HTTP ${response.status}. Ask again later`,
        );
      let body: unknown;
      try {
        body = await response.json();
      } catch {
        throw new UncachedError(
          "Wikidata's answer wasn't JSON. Ask again later",
        );
      }
      return idsIn(body);
    },
  };
}

/** The query for `slugs`. Each is checked again here: a quote in one would change the query. */
function sparqlOf(slugs: readonly string[]): string {
  const values = slugs.map((slug) => {
    if (!LETTERBOXD_SLUG.test(slug))
      throw new Error("Not a Letterboxd film slug");
    return `"${slug}"`;
  });
  return `SELECT ?slug ?tmdb WHERE { VALUES ?slug { ${values.join(" ")} } ?film wdt:${LETTERBOXD_PROPERTY} ?slug; wdt:${TMDB_PROPERTY} ?tmdb. }`;
}

function idsIn(body: unknown): Map<string, Set<string>> {
  const rows = (body as { results?: { bindings?: unknown } } | null)?.results
    ?.bindings;
  if (!Array.isArray(rows))
    throw new UncachedError("Wikidata gave no list of films. Ask again later");
  const ids = new Map<string, Set<string>>();
  for (const row of rows as ({
    slug?: { value?: unknown };
    tmdb?: { value?: unknown };
  } | null)[]) {
    const slug = row?.slug?.value;
    const tmdb = row?.tmdb?.value;
    // Anyone can edit Wikidata, so a value that isn't an id is passed over.
    if (
      typeof slug !== "string" ||
      typeof tmdb !== "string" ||
      !TMDB_ID.test(tmdb)
    )
      continue;
    const known = ids.get(slug);
    if (known === undefined) ids.set(slug, new Set([tmdb]));
    else known.add(tmdb);
  }
  return ids;
}
