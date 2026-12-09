// The server that fetches Sources and previews (SPEC §12).
import { serve } from "@hono/node-server";
import type { FetchedPreview } from "@sortpile/core";
import { createApp } from "./app.ts";
import { MetadataCache } from "./cache.ts";
import { portFrom } from "./config.ts";
import { createGenericProvider } from "./providers/generic/provider.ts";
import {
  createSteamProvider,
  type SteamTagNames,
} from "./providers/steam/provider.ts";
import { createTmdbProvider } from "./providers/tmdb/provider.ts";
import { ProviderQueues } from "./queue.ts";
import { createSteamSources } from "./sources/steam.ts";

const port = portFrom(process.env);
const app = createApp({
  cache: new MetadataCache<FetchedPreview>(),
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
});
serve({ fetch: app.fetch, port }, (info) => {
  console.log(`sortpile server on http://localhost:${info.port}`);
});
