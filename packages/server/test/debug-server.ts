// Test-only: the sortpile server in debug mode, for the web app's e2e tests of the Inspector. It inspects
// pages of a local fixture server and Sources that replay recorded answers, so nothing reaches the
// network. Run it with the token to accept in
// `SORTPILE_DEBUG_TOKEN`; once both servers listen it prints `READY <app port> <page origin>`.
import { readFileSync } from "node:fs";
import { serve } from "@hono/node-server";
import type { FetchedPreview } from "@sortpile/core";
import { createApp } from "../src/app.ts";
import { MetadataCache, previewFreshMs } from "../src/cache.ts";
import type { CachedMatch } from "../src/catalog.ts";
import { DEBUG_TOKEN_NAME } from "../src/inspect/inspect.ts";
import { createGenericProvider } from "../src/providers/generic/provider.ts";
import { createIgdbClient } from "../src/providers/igdb/client.ts";
import { offlineFilmLinks } from "./offline-film-links.ts";
import { createTmdbClient } from "../src/providers/tmdb/client.ts";
import { ProviderQueues } from "../src/queue.ts";
import { createGogSources } from "../src/sources/gog.ts";
import { createLetterboxdSources } from "../src/sources/letterboxd.ts";
import { createSteamSources } from "../src/sources/steam.ts";
import { startTestServer, testFetchOptions } from "./test-server.ts";

/** A page with the metadata the Inspector shows, and markup it must show as text only. */
const PAGE = `<!doctype html>
<html>
<head>
<title>Fixture Lamp</title>
<link rel="canonical" href="javascript:alert(1)">
<meta property="og:title" content="Fixture Lamp">
<meta name="keywords" content="&lt;img src=x onerror=alert(1)&gt;">
<script type="application/ld+json">{"@type":"Product","name":"Fixture Lamp"}</script>
</head>
<body>A body the Inspector never shows.</body>
</html>`;

const pages = await startTestServer((_request, response) => {
  response.writeHead(200, { "content-type": "text/html; charset=utf-8" });
  response.end(PAGE);
});

/** The recorded answer of each Source request, by a part of its URL; the first that matches. */
const SOURCE_ANSWERS: readonly [part: string, file: string, type: string][] = [
  ["GetPlayerSummaries", "steam/get-player-summaries.json", "application/json"],
  ["GetWishlist", "steam/get-wishlist.json", "application/json"],
  ["GetOwnedGames", "steam/get-owned-games.json", "application/json"],
  ["/games/stats", "gog/library-page-last.json", "application/json"],
  ["public_wishlist", "gog/wishlist-search-page-2.json", "application/json"],
  ["/wishlist", "gog/wishlist-page.html", "text/html"],
  ["/rss/", "letterboxd/rss-filmfan_demo.xml", "application/rss+xml"],
];

/** A Source's `fetch`: a recorded answer, or 404. */
const replaySource: typeof fetch = async (input) => {
  const answer = SOURCE_ANSWERS.find(([part]) => String(input).includes(part));
  if (answer === undefined) return new Response("", { status: 404 });
  const [, file, type] = answer;
  return new Response(
    readFileSync(new URL(`./fixtures/${file}`, import.meta.url)),
    { headers: { "content-type": type } },
  );
};

const token = process.env[DEBUG_TOKEN_NAME];
const cache = new MetadataCache<FetchedPreview>({
  path: ":memory:",
  freshMsOf: previewFreshMs,
});
const app = createApp(
  {
    cache,
    queues: new ProviderQueues(),
    providers: [createGenericProvider({ fetch: testFetchOptions(pages) })],
    steam: createSteamSources({
      fetch: replaySource,
      env: { STEAM_API_KEY: "test-steam-api-key-value" },
    }),
    letterboxd: createLetterboxdSources({ fetch: replaySource }),
    gog: createGogSources({ fetch: replaySource }),
    // Never asked: the fixture page is a generic product, with no Catalog.
    matchCache: new MetadataCache<CachedMatch>({ path: ":memory:" }),
    timesCache: new MetadataCache<never>({ path: ":memory:" }),
    ...offlineFilmLinks,
    tmdb: createTmdbClient(),
    igdb: createIgdbClient(),
  },
  { debugToken: token, env: { [DEBUG_TOKEN_NAME]: token } },
);

serve({ fetch: app.fetch, port: 0, hostname: "127.0.0.1" }, (info) => {
  console.log(`READY ${info.port} ${pages.origin}`);
});
