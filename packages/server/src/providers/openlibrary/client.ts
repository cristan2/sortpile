// The Open Library client (SPEC §12.4): JSON from Open Library's public API, each request a task on the
// `openlibrary` queue, so lookups, previews and later Sources together keep to its rate.
import { UncachedError } from "../../cache.ts";
import { recordingFetch } from "../../inspect/recorder.ts";
import { USER_AGENT } from "../../net/safe-fetch.ts";
import { PROVIDER_BUSY } from "../../previews.ts";
import { QueueFullError, type ProviderQueues } from "../../queue.ts";
import { retryAfterMs } from "../retry-after.ts";

/**
 * How long one request may take *(default)*. Open Library cuts a search off at about 10 s itself, with a
 * 503 (docs/measurements/K1.md §1).
 */
export const OPEN_LIBRARY_TIMEOUT_MS = 20_000;
/** Open Library's site; a path such as `search.json` follows. */
export const OPEN_LIBRARY_URL = "https://openlibrary.org/";
/** How long to wait after a 429 or 503 that names no `Retry-After` *(default)*: what its 503 names. */
export const OPEN_LIBRARY_DEFAULT_RETRY_AFTER_MS = 30_000;

const HTTP_FORBIDDEN = 403;
const HTTP_NOT_FOUND = 404;
const HTTP_TOO_MANY_REQUESTS = 429;
const HTTP_UNAVAILABLE = 503;

/** What `get` gives when Open Library answers 404: it doesn't know what was asked for. */
export const NOT_FOUND = Symbol("Open Library not found");

/** Open Library answered 503: it is down, or what was asked took it too long. */
export class OverloadedError extends UncachedError {
  constructor() {
    super("Open Library is busy. Ask again later");
    this.name = "OverloadedError";
  }
}

/** Open Library answered 403: what was asked for is private, as a person's reading log may be. */
export class ForbiddenError extends UncachedError {
  constructor() {
    super("Open Library refused to show this");
    this.name = "ForbiddenError";
  }
}

export interface OpenLibraryClient {
  /**
   * Open Library's JSON object for `path` with `params`, or `NOT_FOUND`. Every other failure is an
   * `UncachedError`: a passing problem, a full queue, or a request not sent because Open Library asked to
   * be left alone for a while (`Retry-After`); an `OverloadedError` for a 503, a
   * `ForbiddenError` for a 403.
   */
  get(
    path: string,
    params?: Readonly<Record<string, string>>,
  ): Promise<object | typeof NOT_FOUND>;
}

export interface OpenLibraryClientOptions {
  readonly queues: ProviderQueues;
  /** Replaceable in tests, which replay recorded answers. */
  readonly fetch?: typeof fetch;
  /** The clock in milliseconds, replaceable in tests. */
  readonly now?: () => number;
}

export function createOpenLibraryClient(
  options: OpenLibraryClientOptions,
): OpenLibraryClient {
  // Recorded only while an inspection runs (§16.2).
  const fetchFn = recordingFetch(options.fetch ?? fetch);
  const now = options.now ?? Date.now;
  /** Nothing is sent before this time: a 429 or 503 asked to wait. */
  let pausedUntil = 0;

  function refuseWhilePaused(): void {
    if (now() < pausedUntil)
      throw new UncachedError("Open Library asked us to wait. Ask again later");
  }

  async function send(url: URL): Promise<object | typeof NOT_FOUND> {
    // Again here: the pause may have begun while this waited in the queue.
    refuseWhilePaused();
    let response: Response;
    try {
      response = await fetchFn(url, {
        headers: { "user-agent": USER_AGENT, accept: "application/json" },
        signal: AbortSignal.timeout(OPEN_LIBRARY_TIMEOUT_MS),
      });
    } catch {
      throw new UncachedError("Open Library didn't answer. Ask again later");
    }
    if (response.status === HTTP_NOT_FOUND) return NOT_FOUND;
    if (response.status === HTTP_FORBIDDEN) throw new ForbiddenError();
    if (
      response.status === HTTP_TOO_MANY_REQUESTS ||
      response.status === HTTP_UNAVAILABLE
    )
      pausedUntil =
        now() +
        retryAfterMs(
          response.headers.get("retry-after"),
          now(),
          OPEN_LIBRARY_DEFAULT_RETRY_AFTER_MS,
        );
    if (response.status === HTTP_UNAVAILABLE) throw new OverloadedError();
    if (!response.ok)
      throw new UncachedError(
        `Open Library answered HTTP ${response.status}. Ask again later`,
      );
    const body: unknown = await response.json().catch(() => undefined);
    if (typeof body !== "object" || body === null)
      throw new UncachedError(
        "Open Library's answer wasn't JSON. Ask again later",
      );
    return body;
  }

  return {
    async get(path, params = {}) {
      refuseWhilePaused();
      const url = new URL(path, OPEN_LIBRARY_URL);
      for (const [name, value] of Object.entries(params))
        url.searchParams.set(name, value);
      try {
        return await options.queues.for("openlibrary").run(() => send(url));
      } catch (error) {
        if (error instanceof QueueFullError)
          throw new UncachedError(PROVIDER_BUSY);
        throw error;
      }
    },
  };
}
