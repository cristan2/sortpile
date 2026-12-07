// The shapes of `POST /api/previews` (SPEC §12.2), shared by the web app and the server.
import type { Preview } from "../model/types.ts";

export const PREVIEWS_PATH = "/api/previews";

/** Most URLs in one request. */
export const MAX_PREVIEW_URLS = 500;

/** Longest URL accepted, in characters. Longer ones are refused with the whole request. */
export const MAX_PREVIEW_URL_LENGTH = 2048;

export interface PreviewsRequest {
  readonly urls: readonly string[];
}

/** Why a URL has no preview: not a URL, no provider for it, or a fetch that failed or was refused. */
export interface PreviewError {
  readonly error: string;
  /** Set when the server didn't fetch the URL this time because it was busy: ask again later. */
  readonly retryLater?: true;
}

export type PreviewResult = Preview | PreviewError;

/** One entry for every distinct URL of the request, keyed by the URL exactly as it was sent. */
export interface PreviewsResponse {
  readonly previews: Readonly<Record<string, PreviewResult>>;
}

/** Tells an error from a Preview, or from a parsed request. */
export function isPreviewError<T extends object>(
  value: T | PreviewError,
): value is PreviewError {
  return "error" in value;
}
