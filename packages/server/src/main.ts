// The server that fetches Sources and previews (SPEC §12).
import { serve } from "@hono/node-server";
import type { FetchedPreview } from "@sortpile/core";
import { createApp, type AppServices } from "./app.ts";
import type { CachedMatch } from "./catalog.ts";
import type { CachedTimes } from "./completion-times.ts";
import { MetadataCache, previewFreshMs } from "./cache.ts";
import { clientAddress } from "./client-address.ts";
import { ShareStore } from "./shares/store.ts";
import { limitedPerson } from "./access/access.ts";
import { accessFrom, isProduction, portFrom } from "./config.ts";
import { hasKey } from "./env.ts";
import { DEBUG_TOKEN_NAME } from "./inspect/inspect.ts";
import {
  MAX_NEW_SHARES,
  MAX_OPEN_SHARE_REQUESTS,
  MAX_SIGN_IN_ATTEMPTS,
  NEW_SHARE_WINDOW_MS,
  RequestLimiter,
} from "./limiter.ts";
import { createGenericProvider } from "./providers/generic/provider.ts";
import {
  createGogProvider,
  type GogCurrencies,
} from "./providers/gog/provider.ts";
import {
  createItadProvider,
  type ItadGameId,
} from "./providers/itad/provider.ts";
import {
  createSteamProvider,
  type SteamTagNames,
} from "./providers/steam/provider.ts";
import { createShortLinks } from "./providers/letterboxd/short-links.ts";
import { createWikidataClient } from "./providers/wikidata/client.ts";
import { createIgdbClient } from "./providers/igdb/client.ts";
import { createIgdbProvider } from "./providers/igdb/provider.ts";
import { createOpenLibraryClient } from "./providers/openlibrary/client.ts";
import {
  createBookLookup,
  editionFreshMs,
  type Edition,
} from "./providers/openlibrary/books.ts";
import { createOpenLibraryProvider } from "./providers/openlibrary/provider.ts";
import { createTmdbClient } from "./providers/tmdb/client.ts";
import { createTmdbProvider } from "./providers/tmdb/provider.ts";
import { ProviderQueues } from "./queue.ts";
import { createGogSources } from "./sources/gog.ts";
import { createLetterboxdSources } from "./sources/letterboxd.ts";
import { createOpenLibrarySources } from "./sources/open-library.ts";
import { createSteamSources } from "./sources/steam.ts";

const port = portFrom(process.env);
// Read before anything opens: in production a missing secret stops the start (§12.7).
const access = accessFrom(process.env);
// Outside production nothing is limited, and fly.io's header can't be trusted (§12.8).
const isLimited = isProduction(process.env);
// A preview with a Price stays fresh only as long as its Price (§12.3).
const cache = new MetadataCache<FetchedPreview>({ freshMsOf: previewFreshMs });
const queues = new ProviderQueues();
const generic = createGenericProvider();
// One IGDB client for previews and matches, so both share one Twitch token.
const igdb = createIgdbClient();
// One Open Library client, so lookups, previews and reading logs share one queue and its pauses.
const openLibrary = createOpenLibraryClient({ queues });
// One book lookup for previews and matches, so both share what editions' pages said.
const books = createBookLookup({
  client: openLibrary,
  // Another connection to the same cache file, for editions under their `edition:openlibrary:` keys.
  editionCache: new MetadataCache<Edition | null>({
    freshMsOf: editionFreshMs,
  }),
});
const services: AppServices = {
  cache,
  queues,
  // Asked in order. The generic provider handles every generic key, so it comes last; the GOG and ITAD
  // providers, before it, take GOG's, Humble's and Fanatical's game pages.
  providers: [
    // A second connection to the same cache file, typed for the tag names it keeps under their own key.
    createSteamProvider({ tagCache: new MetadataCache<SteamTagNames>() }),
    // Without TMDB_TOKEN it answers TMDB keys with an error, and the other providers still work (§12.6).
    createTmdbProvider(),
    // Without the Twitch keys it answers IGDB keys with an error, and the other providers still work (§12.6).
    createIgdbProvider({ client: igdb }),
    createOpenLibraryProvider({ books }),
    createGogProvider({
      page: generic,
      pageCache: cache,
      queues,
      // Another connection to the same cache file, for each country's currencies under `gog:currencies:`.
      currencyCache: new MetadataCache<GogCurrencies>(),
    }),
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
  gog: createGogSources(),
  openLibrary: createOpenLibrarySources({ client: openLibrary }),
  // Another connection to the same cache file, typed for catalog matches under their `match:` keys.
  matchCache: new MetadataCache<CachedMatch>(),
  // And one for completion times, under their `times:` keys.
  timesCache: new MetadataCache<CachedTimes>(),
  // Without TMDB_TOKEN every lookup answers with an error, and the rest still works (§12.6).
  tmdb: createTmdbClient(),
  wikidata: createWikidataClient(),
  shortLinks: createShortLinks(),
  // Without TWITCH_CLIENT_ID and TWITCH_CLIENT_SECRET every Steam appid answers with an error (§12.6).
  igdb,
  books,
  // In a file of its own (ADR 0011). Opening it deletes the copies that ended while the server was down.
  shares: new ShareStore(),
};
// Debug mode (§16.1): only while SORTPILE_DEBUG_TOKEN is set does `POST /api/inspect` exist.
const app = createApp(services, {
  access: access && {
    settings: access,
    signInLimiter: isLimited
      ? new RequestLimiter({
          person: clientAddress,
          maxRequests: MAX_SIGN_IN_ATTEMPTS,
        })
      : undefined,
  },
  debugToken: process.env[DEBUG_TOKEN_NAME],
  requestLimiter: isLimited
    ? new RequestLimiter({ person: limitedPerson })
    : undefined,
  newShareLimiter: isLimited
    ? new RequestLimiter({
        person: limitedPerson,
        maxRequests: MAX_NEW_SHARES,
        windowMs: NEW_SHARE_WINDOW_MS,
      })
    : undefined,
  // They need no session, so only the address says who asks.
  openShareLimiter: isLimited
    ? new RequestLimiter({
        person: clientAddress,
        maxRequests: MAX_OPEN_SHARE_REQUESTS,
      })
    : undefined,
});
serve({ fetch: app.fetch, port }, (info) => {
  console.log(`sortpile server on http://localhost:${info.port}`);
  if (process.env[DEBUG_TOKEN_NAME]?.trim())
    console.log("Debug mode: POST /api/inspect is on");
});
