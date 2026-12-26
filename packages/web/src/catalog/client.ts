import {
  CATALOG_MATCH_PATH,
  COMPLETION_TIMES_PATH,
  type CatalogMatchRequest,
  type CatalogMatchResponse,
  type CatalogQuery,
  type CompletionTimesRequest,
  type CompletionTimesResponse,
} from "@sortpile/core";
import { throwIfEnded } from "../access/access.ts";
import { throwIfTooMany } from "../rateLimit.ts";

/**
 * Asks the server for catalog entries (§12.2). Rejects when the request fails as a whole, with a
 * `TooManyRequestsError` for a 429 and a `SessionEndedError` for a 401.
 */
export async function fetchCatalogMatches(
  queries: readonly CatalogQuery[],
): Promise<CatalogMatchResponse> {
  const request: CatalogMatchRequest = { queries };
  const response = await fetch(CATALOG_MATCH_PATH, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(request),
  });
  throwIfEnded(response);
  throwIfTooMany(response);
  if (!response.ok)
    throw new Error(
      `The server answered ${response.status} to catalog matches.`,
    );
  const body = (await response.json()) as Partial<CatalogMatchResponse>;
  if (!Array.isArray(body.matches) || body.matches.length !== queries.length)
    throw new Error("The server's catalog answer has no match per query.");
  return body as CatalogMatchResponse;
}

/**
 * Asks the server for the completion times of IGDB games (§12.2). Rejects as `fetchCatalogMatches` does.
 */
export async function fetchCompletionTimes(
  gameIds: readonly string[],
): Promise<CompletionTimesResponse> {
  const request: CompletionTimesRequest = { gameIds };
  const response = await fetch(COMPLETION_TIMES_PATH, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(request),
  });
  throwIfEnded(response);
  throwIfTooMany(response);
  if (!response.ok)
    throw new Error(
      `The server answered ${response.status} to completion times.`,
    );
  const body = (await response.json()) as Partial<CompletionTimesResponse>;
  if (!Array.isArray(body.times) || body.times.length !== gameIds.length)
    throw new Error("The server's completion times have no answer per game.");
  return body as CompletionTimesResponse;
}
