// The server that fetches Sources and previews (SPEC §12).
import { serve } from "@hono/node-server";
import type { FetchedPreview } from "@sortpile/core";
import { createApp } from "./app.ts";
import type { CachedMatch } from "./catalog.ts";
import { MetadataCache, previewFreshMs } from "./cache.ts";
import { portFrom } from "./config.ts";
import { hasKey } from "./env.ts";
import { createGenericProvider } from "./providers/generic/provider.ts";
import {
  createItadProvider,
  type ItadGameId,
} from "./providers/itad/provider.ts";
import {
  createSteamProvider,
  type SteamTagNames,
} from "./providers/steam/provider.ts";
import { createTmdbClient } from "./providers/tmdb/client.ts";
import { createTmdbProvider } from "./providers/tmdb/provider.ts";
import { ProviderQueues } from "./queue.ts";
import { createLetterboxdSources } from "./sources/letterboxd.ts";
import { createSteamSources } from "./sources/steam.ts";

const port = portFrom(process.env);
// A preview with a Price stays fresh only as long as its Price (§12.3).
const cache = new MetadataCache<FetchedPreview>({ freshMsOf: previewFreshMs });
const queues = new ProviderQueues();
const generic = createGenericProvider();
const app = createApp({
  cache,
  queues,
  // Asked in order. The generic provider handles every generic key, so it comes last; the ITAD
  // provider, before it, takes Humble's and Fanatical's game pages.
  providers: [
    // A second connection to the same cache file, typed for the tag names it keeps under their own key.
    createSteamProvider({ tagCache: new MetadataCache<SteamTagNames>() }),
    // Without TMDB_TOKEN it answers TMDB keys with an error, and the other providers still work (§12.6).
    createTmdbProvider(),
    // Only with ITAD_API_KEY: without it these pages stay with the generic provider, with no Price (§12.6).
    ...(hasKey("ITAD_API_KEY")
      ? [
          createItadProvider({
            page: generic,
            pageCache: cache,
            queues,
            // Another connection to the same cache file, for game ids under their `itad:title:` keys.
            idCache: new MetadataCache<ItadGameId>(),
          }),
        ]
      : []),
    generic,
  ],
  steam: createSteamSources(),
  letterboxd: createLetterboxdSources(),
  // Another connection to the same cache file, typed for catalog matches under their `match:` keys.
  matchCache: new MetadataCache<CachedMatch>(),
  // Without TMDB_TOKEN every lookup answers with an error, and the rest still works (§12.6).
  tmdb: createTmdbClient(),
});
serve({ fetch: app.fetch, port }, (info) => {
  console.log(`sortpile server on http://localhost:${info.port}`);
});
