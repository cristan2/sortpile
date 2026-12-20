import {
  PREVIEWS_PATH,
  type PreviewsRequest,
  type PreviewsResponse,
} from "@sortpile/core";
import { throwIfEnded } from "../access/access.ts";
import { throwIfTooMany } from "../rateLimit.ts";

/**
 * Asks the server for previews (§12.2), with Prices for the Store country, the only part of the Settings
 * it sends (ADR 0002). Rejects when the request fails as a whole, with a `TooManyRequestsError` for a 429 and a
 * `SessionEndedError` for a 401.
 */
export async function fetchPreviews(
  urls: readonly string[],
  country?: string,
): Promise<PreviewsResponse> {
  const request: PreviewsRequest =
    country === undefined ? { urls } : { urls, country };
  const response = await fetch(PREVIEWS_PATH, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(request),
  });
  throwIfEnded(response);
  throwIfTooMany(response);
  if (!response.ok)
    throw new Error(`The server answered ${response.status} to previews.`);
  const body = (await response.json()) as Partial<PreviewsResponse>;
  if (typeof body.previews !== "object" || body.previews === null)
    throw new Error("The server's previews answer has no previews.");
  return body as PreviewsResponse;
}
