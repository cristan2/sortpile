// The server that fetches Sources and previews (SPEC §12).
import { serve } from "@hono/node-server";
import type { FetchedPreview } from "@sortpile/core";
import { createApp } from "./app.ts";
import type { CachedMatch } from "./catalog.ts";
import { MetadataCache, previewFreshMs } from "./cache.ts";
import { portFrom } from "./config.ts";
import { createGenericProvider } from "./providers/generic/provider.ts";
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
const app = createApp({
  // A preview with a Price stays fresh only as long as its Price (§12.3).
  cache: new MetadataCache<FetchedPreview>({ freshMsOf: previewFreshMs }),
  queues: new ProviderQueues(),
  // The generic provider handles only generic keys, so service providers can go anywhere in the list.
  providers: [
    // A second connection to the same cache file, typed for the tag names it keeps under their own key.
    createSteamProvider({ tagCache: new MetadataCache<SteamTagNames>() }),
    // Without TMDB_TOKEN it answers TMDB keys with an error, and the other providers still work (§12.6).
    createTmdbProvider(),
    createGenericProvider(),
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
