import {
  CATALOG_MATCH_PATH,
  type CatalogMatchRequest,
  type CatalogMatchResponse,
  type CatalogQuery,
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
