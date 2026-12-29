import { serveStatic } from "@hono/node-server/serve-static";
import {
  CATALOG_MATCH_PATH,
  COMPLETION_TIMES_PATH,
  DEBUG_TOKEN_HEADER,
  INSPECT_PATH,
  isCatalogMatchError,
  isCompletionTimesError,
  isPreviewError,
  MAX_CATALOG_QUERIES,
  MAX_CATALOG_TITLE_LENGTH,
  MAX_COMPLETION_TIME_GAMES,
  MAX_IGDB_GAME_ID_DIGITS,
  MAX_PREVIEW_URL_LENGTH,
  MAX_PREVIEW_URLS,
  PREVIEWS_PATH,
  LETTERBOXD_DIARY_PATH,
  GOG_LIBRARY_PATH,
  GOG_WISHLIST_PATH,
  OPEN_LIBRARY_SHELF_PATH,
  STEAM_LIBRARY_PATH,
  STEAM_RESOLVE_PATH,
  STEAM_WISHLIST_PATH,
  SESSION_PATH,
  SHARE_PAGE_PATH,
  WELCOME_PATH,
  type ApiErrorResponse,
  type CatalogMatchResponse,
  type CompletionTimesResponse,
  type PreviewsResponse,
  type SessionResponse,
  version,
} from "@sortpile/core";
import { Hono, type Context } from "hono";
import { bodyLimit } from "hono/body-limit";
import { existsSync, readFileSync } from "node:fs";
import { createAccess, personOf, type AccessOptions } from "./access/access.ts";
import { landingPage } from "./access/landing.ts";
import { isSecret } from "./access/secrets.ts";
import { loggedError, tooManyRequests } from "./answers.ts";
import {
  matchCatalog,
  parseCatalogMatchRequest,
  type CatalogServices,
} from "./catalog.ts";
import {
  lookUpCompletionTimes,
  parseCompletionTimesRequest,
  type CompletionTimesServices,
} from "./completion-times.ts";
import {
  lookUpPreviews,
  parsePreviewsRequest,
  type PreviewServices,
} from "./previews.ts";
import type { AccessSettings } from "./config.ts";
import type { Env } from "./env.ts";
import {
  inspect,
  isInspectRefusal,
  parseInspectRequest,
} from "./inspect/inspect.ts";
import type { RequestLimiter } from "./limiter.ts";
import { newShareRoute, openShareRoutes } from "./shares/routes.ts";
import type { ShareStore } from "./shares/store.ts";
import { SourceError } from "./sources/errors.ts";
import type { GogSources } from "./sources/gog.ts";
import type { LetterboxdSources } from "./sources/letterboxd.ts";
import type { OpenLibrarySources } from "./sources/open-library.ts";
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

/**
 * Largest completion times request body, in bytes: the most game ids at their longest, every character
 * escaped, each with its quotes and comma.
 */
export const MAX_COMPLETION_TIMES_BODY_BYTES =
  MAX_COMPLETION_TIME_GAMES *
    (MAX_IGDB_GAME_ID_DIGITS * JSON_ESCAPE_LENGTH + JSON_PER_URL_BYTES) +
  JSON_OVERHEAD_BYTES;

/** Largest inspection request body, in bytes: one URL at its longest, every character escaped, and the rest. */
export const MAX_INSPECT_BODY_BYTES =
  MAX_PREVIEW_URL_LENGTH * JSON_ESCAPE_LENGTH + JSON_OVERHEAD_BYTES;

export interface AppOptions {
  /** Access control (§12.7): set, only people who signed in may use the server. Missing, everything is open. */
  readonly access?: AccessOptions | undefined;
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
  /** Counts the Share links each person makes (§13.3.6). Missing, nothing is limited, as outside production. */
  readonly newShareLimiter?: RequestLimiter<Context> | undefined;
  /**
   * Counts each client's requests to the two open Share link endpoints (§13.3.6). Missing, nothing is
   * limited, as outside production.
   */
  readonly openShareLimiter?: RequestLimiter<Context> | undefined;
  /** Where the secrets an inspection redacts are read from (§12.6). Replaceable in tests. */
  readonly env?: Env;
  /** Where the built web app is. Replaceable in tests. */
  readonly webDist?: string;
}

export interface AppServices
  extends PreviewServices, CatalogServices, CompletionTimesServices {
  readonly steam: SteamSources;
  readonly letterboxd: LetterboxdSources;
  readonly gog: GogSources;
  readonly openLibrary: OpenLibrarySources;
  readonly shares: ShareStore;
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

/** The HTML of a page of the built web app, or undefined where it isn't built, as in development. */
function builtPage(webDist: string, name: string): string | undefined {
  const file = `${webDist}/${name}`;
  return existsSync(file) ? readFileSync(file, "utf8") : undefined;
}

/** The landing page this server shows, or undefined where the web app isn't built, as in development. */
function landingFrom(
  webDist: string,
  settings: AccessSettings | undefined,
): string | undefined {
  const html = builtPage(webDist, "landing.html");
  return html === undefined ? undefined : landingPage(html, settings);
}

export function createApp(
  services: AppServices,
  options: AppOptions = {},
): Hono {
  const app = new Hono();
  app.onError((error, c) => {
    console.error(`sortpile could not answer a request: ${loggedError(error)}`);
    return c.json<ApiErrorResponse>(
      { error: "The sortpile server failed. Try again later." },
      500,
    );
  });
  app.get("/api/health", (c) => c.json({ ok: true, version }));
  const access = options.access && createAccess(options.access);
  if (access !== undefined) app.route("/", access.routes);
  // A way in that is off, and every other path there, in place of the web app.
  app.all("/auth/*", (c) => c.notFound());

  const webDist = options.webDist ?? WEB_DIST;
  const landing = landingFrom(webDist, options.access?.settings);
  /** Answers the landing page, or 404 where the web app isn't built. */
  const showLanding = (c: Context, cacheControl: string) => {
    if (landing === undefined) return c.notFound();
    c.header("cache-control", cacheControl);
    return c.html(landing);
  };
  // Asked for again each time, as its ways in may have been turned on or off.
  for (const path of [WELCOME_PATH, `${WELCOME_PATH}/`])
    app.get(path, (c) => showLanding(c, "no-cache"));
  // The web app's other files, open to everyone as they hold no secret. Its pages aren't among them.
  app.get("/assets/*", serveStatic({ root: webDist }));

  // A Share link's page (§13.4), the same for every link: the server knows no Board's name, and whether the
  // link still works is for the page to ask.
  const sharePage = builtPage(webDist, "share.html");
  app.get(`${SHARE_PAGE_PATH}/*`, (c) => {
    if (sharePage === undefined) return c.notFound();
    c.header("cache-control", "no-cache");
    // The page says both too, but only once its HTML is read (§13.4.6).
    c.header("referrer-policy", "no-referrer");
    c.header("x-robots-tag", "noindex");
    return c.html(sharePage);
  });
  // Reading and deleting a Share link need no session (§13.3).
  app.route("/", openShareRoutes(services.shares, options.openShareLimiter));

  if (access !== undefined) {
    // The gate: nothing registered after it answers someone who hasn't signed in.
    app.use("*", async (c, next) => {
      if (access.enter(c) !== undefined) return next();
      if (/^\/api(\/|$)/.test(c.req.path))
        return c.json<ApiErrorResponse>(
          { error: "Your session has ended. Sign in again." },
          401,
        );
      return c.req.path === "/" ? showLanding(c, "no-store") : c.redirect("/");
    });
  }
  const { requestLimiter } = options;
  if (requestLimiter !== undefined) {
    // After the gate, so that only people let in are counted, and before every other API route.
    app.use("/api/*", async (c, next) => {
      const waitMs = requestLimiter.count(c);
      if (waitMs === undefined) return next();
      return tooManyRequests(c, waitMs);
    });
  }
  app.get(SESSION_PATH, (c) => {
    c.header("cache-control", "no-store");
    const person = personOf(c);
    if (person === undefined)
      return c.json<SessionResponse>({ access: "open" });
    return c.json<SessionResponse>(
      person.way === "steam"
        ? { access: "steam", steamId: person.steamId }
        : { access: "password" },
    );
  });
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
  app.post(
    COMPLETION_TIMES_PATH,
    bodyLimit({
      maxSize: MAX_COMPLETION_TIMES_BODY_BYTES,
      onError: (c) => c.json({ error: "The request body is too large" }, 413),
    }),
    async (c) => {
      let body: unknown;
      try {
        body = await c.req.json();
      } catch {
        return c.json({ error: "The body must be JSON" }, 400);
      }
      const request = parseCompletionTimesRequest(body);
      if (isCompletionTimesError(request)) {
        return c.json({ error: request.error }, 400);
      }
      const response: CompletionTimesResponse = {
        times: await lookUpCompletionTimes(request.gameIds, services),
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
  app.get(OPEN_LIBRARY_SHELF_PATH, (c) => {
    c.header("cache-control", "no-store");
    return answer(c, () =>
      services.openLibrary.shelf(
        c.req.query("user") ?? "",
        c.req.query("shelf") ?? "",
      ),
    );
  });
  app.route("/", newShareRoute(services.shares, options.newShareLimiter));
  const debugToken = options.debugToken?.trim();
  if (debugToken !== undefined && debugToken !== "") {
    // Debug mode only (§16.1). Without the token it answers as an unknown path does, so it can't be told
    // apart from one. Never cached and never logged.
    app.post(
      INSPECT_PATH,
      async (c, next) => {
        if (!isSecret(c.req.header(DEBUG_TOKEN_HEADER), debugToken))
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
  // The app's page, at every other path. Not kept: the same address is the landing page without a session.
  app.get(
    "/*",
    async (c, next) => {
      c.header("cache-control", "no-store");
      await next();
    },
    serveStatic({ path: `${webDist}/index.html` }),
  );
  return app;
}
