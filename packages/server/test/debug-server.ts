// Test-only: the sortpile server in debug mode, for the web app's e2e tests of the Inspector. It inspects
// pages of a local fixture server, so nothing reaches the network. Run it with the token to accept in
// `SORTPILE_DEBUG_TOKEN`; once both servers listen it prints `READY <app port> <page origin>`.
import { serve } from "@hono/node-server";
import type { FetchedPreview } from "@sortpile/core";
import { createApp } from "../src/app.ts";
import { MetadataCache, previewFreshMs } from "../src/cache.ts";
import type { CachedMatch } from "../src/catalog.ts";
import { DEBUG_TOKEN_NAME } from "../src/inspect/inspect.ts";
import { createGenericProvider } from "../src/providers/generic/provider.ts";
import { createIgdbClient } from "../src/providers/igdb/client.ts";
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
    // Never asked: the fixture page is a generic product, with no Source and no Catalog.
    steam: createSteamSources(),
    letterboxd: createLetterboxdSources(),
    gog: createGogSources(),
    matchCache: new MetadataCache<CachedMatch>({ path: ":memory:" }),
    tmdb: createTmdbClient(),
    igdb: createIgdbClient(),
  },
  { debugToken: token, env: { [DEBUG_TOKEN_NAME]: token } },
);

serve({ fetch: app.fetch, port: 0, hostname: "127.0.0.1" }, (info) => {
  console.log(`READY ${info.port} ${pages.origin}`);
});
