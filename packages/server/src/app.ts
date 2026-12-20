import { serveStatic } from "@hono/node-server/serve-static";
import {
  CATALOG_MATCH_PATH,
  DEBUG_TOKEN_HEADER,
  INSPECT_PATH,
  isCatalogMatchError,
  isPreviewError,
  MAX_CATALOG_QUERIES,
  MAX_CATALOG_TITLE_LENGTH,
  MAX_PREVIEW_URL_LENGTH,
  MAX_PREVIEW_URLS,
  PREVIEWS_PATH,
  LETTERBOXD_DIARY_PATH,
  GOG_LIBRARY_PATH,
  GOG_WISHLIST_PATH,
  STEAM_LIBRARY_PATH,
  STEAM_RESOLVE_PATH,
  STEAM_WISHLIST_PATH,
  WELCOME_PATH,
  type ApiErrorResponse,
  type CatalogMatchResponse,
  type PreviewsResponse,
} from "@sortpile/core";
import { Hono, type Context } from "hono";
import { basicAuth } from "hono/basic-auth";
import { HTTPException } from "hono/http-exception";
import { timingSafeEqual } from "node:crypto";
import { bodyLimit } from "hono/body-limit";
import {
  matchCatalog,
  parseCatalogMatchRequest,
  type CatalogServices,
} from "./catalog.ts";
import {
  lookUpPreviews,
  parsePreviewsRequest,
  type PreviewServices,
} from "./previews.ts";
import type { Env } from "./env.ts";
import {
  inspect,
  isInspectRefusal,
  parseInspectRequest,
} from "./inspect/inspect.ts";
import type { RequestLimiter } from "./limiter.ts";
import { SourceError } from "./sources/errors.ts";
import type { GogSources } from "./sources/gog.ts";
import type { LetterboxdSources } from "./sources/letterboxd.ts";
import type { SteamSources } from "./sources/steam.ts";

/** Where the built web app is, relative to the working directory (the repository root). */
export const WEB_DIST = "packages/web/dist";

/** The most characters JSON may spend on one character of a string: a `\uXXXX` escape. */
const JSON_ESCAPE_LENGTH = 6;
/** Room for each URL's quotes and comma. */
const JSON_PER_URL_BYTES = 3;
/** Room for the braces and the `urls` name. */
const JSON_OVERHEAD_BYTES = 64;

/** Largest previews request body, in bytes: the most URLs at their longest, every character escaped. */
export const MAX_PREVIEWS_BODY_BYTES =
  MAX_PREVIEW_URLS *
    (MAX_PREVIEW_URL_LENGTH * JSON_ESCAPE_LENGTH + JSON_PER_URL_BYTES) +
  JSON_OVERHEAD_BYTES;

/**
 * Room for each catalog query's other characters: its braces, field names, quotes, comma and a year,
 * or an IMDb id.
 */
const JSON_PER_QUERY_BYTES = 64;

/** Largest catalog match request body, in bytes: the most queries with the longest titles, every character escaped. */
export const MAX_CATALOG_BODY_BYTES =
  MAX_CATALOG_QUERIES *
    (MAX_CATALOG_TITLE_LENGTH * JSON_ESCAPE_LENGTH + JSON_PER_QUERY_BYTES) +
  JSON_OVERHEAD_BYTES;

/** Largest inspection request body, in bytes: one URL at its longest, every character escaped, and the rest. */
export const MAX_INSPECT_BODY_BYTES =
  MAX_PREVIEW_URL_LENGTH * JSON_ESCAPE_LENGTH + JSON_OVERHEAD_BYTES;

/** What the browser's password prompt names. */
const AUTH_REALM = "sortpile";

const MS_PER_SECOND = 1000;

export interface AppOptions {
  /**
   * `SORTPILE_PASSWORD` (§12.7): set, everything but `GET /api/health` answers only a request with it
   * as its HTTP Basic password, under any username. Missing, nothing asks for one.
   */
  readonly password?: string | undefined;
  /**
   * `SORTPILE_DEBUG_TOKEN` (§16.1): set, it mounts `POST /api/inspect`, which answers only a request
   * carrying it. Missing or blank, the endpoint doesn't exist.
   */
  readonly debugToken?: string | undefined;
  /**
   * Counts each person's API requests (§12.8), and one too many answers 429. Missing, nothing is limited,
   * as outside production.
   */
  readonly requestLimiter?: RequestLimiter<Context> | undefined;
  /** Where the secrets an inspection redacts are read from (§12.6). Replaceable in tests. */
  readonly env?: Env;
}

/** Whether `given` is `token`, compared in constant time. */
function tokenMatches(given: string | undefined, token: string): boolean {
  if (given === undefined) return false;
  const a = Buffer.from(given);
  const b = Buffer.from(token);
  return a.length === b.length && timingSafeEqual(a, b);
}

export interface AppServices extends PreviewServices, CatalogServices {
  readonly steam: SteamSources;
  readonly letterboxd: LetterboxdSources;
  readonly gog: GogSources;
}

/** Answers a Source endpoint: its result, or its failure's message with the failure's status. */
async function answer<T>(c: Context, work: () => Promise<T>) {
  try {
    return c.json(await work());
  } catch (error) {
    if (error instanceof SourceError)
      return c.json<ApiErrorResponse>({ error: error.message }, error.status);
    throw error;
  }
}

/**
 * An unexpected error as the log keeps it: its name and where it was thrown. Never its message or its
 * fields, which may quote a URL, a profile or a piece of an answer (§12.6, ADR 0002).
 */
export function loggedError(error: unknown): string {
  if (!(error instanceof Error)) return "unknown error";
  // The stack starts with the message, whose own lines may look like frames.
  const stack = error.stack ?? "";
  const messageAt = stack.indexOf(error.message);
  const frames = stack
    .slice(messageAt < 0 ? 0 : messageAt + error.message.length)
    .split("\n")
    .filter((line) => /^\s+at /.test(line));
  return [error.name, ...frames].join("\n");
}

export function createApp(
  services: AppServices,
  options: AppOptions = {},
): Hono {
  const app = new Hono();
  app.onError((error, c) => {
    // An answer thrown on purpose, such as the password's 401.
    if (error instanceof HTTPException) return error.getResponse();
    console.error(`sortpile could not answer a request: ${loggedError(error)}`);
    return c.json<ApiErrorResponse>(
      { error: "The sortpile server failed. Try again later." },
      500,
    );
  });
  app.get("/api/health", (c) => c.json({ ok: true }));
  const { password } = options;
  if (password !== undefined) {
    // Before every other route, the web app's files included. Only the health check, above, is open.
    app.use(
      "*",
      basicAuth({
        realm: AUTH_REALM,
        verifyUser: (_username, given) => tokenMatches(given, password),
      }),
    );
  }
  const { requestLimiter } = options;
  if (requestLimiter !== undefined) {
    // After the password, so that only people let in are counted, and before every other API route.
    app.use("/api/*", async (c, next) => {
      const waitMs = requestLimiter.count(c);
      if (waitMs === undefined) return next();
      const seconds = Math.ceil(waitMs / MS_PER_SECOND);
      c.header("retry-after", String(seconds));
      return c.json<ApiErrorResponse>(
        {
          error: `Too many requests in a short time. Try again in ${seconds} ${seconds === 1 ? "second" : "seconds"}.`,
        },
        429,
      );
    });
  }
  app.post(
    PREVIEWS_PATH,
    bodyLimit({
      maxSize: MAX_PREVIEWS_BODY_BYTES,
      onError: (c) => c.json({ error: "The request body is too large" }, 413),
    }),
    async (c) => {
      let body: unknown;
      try {
        body = await c.req.json();
      } catch {
        return c.json({ error: "The body must be JSON" }, 400);
      }
      const request = parsePreviewsRequest(body);
      if (isPreviewError(request)) {
        return c.json({ error: request.error }, 400);
      }
      const response: PreviewsResponse = {
        previews: await lookUpPreviews(request.urls, services, request.country),
      };
      return c.json(response);
    },
  );
  app.post(
    CATALOG_MATCH_PATH,
    bodyLimit({
      maxSize: MAX_CATALOG_BODY_BYTES,
      onError: (c) => c.json({ error: "The request body is too large" }, 413),
    }),
    async (c) => {
      let body: unknown;
      try {
        body = await c.req.json();
      } catch {
        return c.json({ error: "The body must be JSON" }, 400);
      }
      const request = parseCatalogMatchRequest(body);
      if (isCatalogMatchError(request)) {
        return c.json({ error: request.error }, 400);
      }
      const response: CatalogMatchResponse = {
        matches: await matchCatalog(request.queries, services),
      };
      return c.json(response);
    },
  );
  app.get(STEAM_RESOLVE_PATH, (c) =>
    answer(c, () => services.steam.resolve(c.req.query("profile") ?? "")),
  );
  app.get(STEAM_WISHLIST_PATH, (c) =>
    answer(c, () => services.steam.wishlist(c.req.query("steamId") ?? "")),
  );
  app.get(STEAM_LIBRARY_PATH, (c) =>
    answer(c, () => services.steam.library(c.req.query("steamId") ?? "")),
  );
  app.get(LETTERBOXD_DIARY_PATH, (c) => {
    // User data: no cache keeps it, neither the server's (ADR 0002) nor a browser's or a proxy's.
    c.header("cache-control", "no-store");
    return answer(c, () =>
      services.letterboxd.diary(c.req.query("user") ?? ""),
    );
  });
  app.get(GOG_LIBRARY_PATH, (c) => {
    // User data: no cache keeps it (ADR 0002).
    c.header("cache-control", "no-store");
    return answer(c, () => services.gog.library(c.req.query("user") ?? ""));
  });
  app.get(GOG_WISHLIST_PATH, (c) => {
    c.header("cache-control", "no-store");
    return answer(c, () => services.gog.wishlist(c.req.query("user") ?? ""));
  });
  const debugToken = options.debugToken?.trim();
  if (debugToken !== undefined && debugToken !== "") {
    // Debug mode only (§16.1). Without the token it answers as an unknown path does, so it can't be told
    // apart from one. Never cached and never logged.
    app.post(
      INSPECT_PATH,
      async (c, next) => {
        if (!tokenMatches(c.req.header(DEBUG_TOKEN_HEADER), debugToken))
          return c.json({ error: "Not found" }, 404);
        c.header("cache-control", "no-store");
        await next();
      },
      bodyLimit({
        maxSize: MAX_INSPECT_BODY_BYTES,
        onError: (c) => c.json({ error: "The request body is too large" }, 413),
      }),
      async (c) => {
        let body: unknown;
        try {
          body = await c.req.json();
        } catch {
          return c.json({ error: "The body must be JSON" }, 400);
        }
        const request = parseInspectRequest(body);
        if (isInspectRefusal(request))
          return c.json<ApiErrorResponse>(
            { error: request.error },
            request.status,
          );
        const inspection = await inspect(request, services, options.env);
        if (isInspectRefusal(inspection))
          return c.json<ApiErrorResponse>(
            { error: inspection.error },
            inspection.status,
          );
        return c.json(inspection);
      },
    );
  }
  // Before the web app, so an unknown API path never gets index.html.
  app.all("/api/*", (c) => c.json({ error: "Not found" }, 404));
  app.get(WELCOME_PATH, serveStatic({ path: `${WEB_DIST}/landing.html` }));
  app.use("/*", serveStatic({ root: WEB_DIST }));
  app.get("/*", serveStatic({ path: `${WEB_DIST}/index.html` }));
  return app;
}
