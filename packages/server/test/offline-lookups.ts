import { MetadataCache } from "../src/cache.ts";
import { createShortLinks } from "../src/providers/letterboxd/short-links.ts";
import {
  createBookLookup,
  type Edition,
} from "../src/providers/openlibrary/books.ts";
import { createOpenLibraryClient } from "../src/providers/openlibrary/client.ts";
import { createWikidataClient } from "../src/providers/wikidata/client.ts";
import { ProviderQueues } from "../src/queue.ts";
import { ShareStore } from "../src/shares/store.ts";

import { createOpenLibrarySources } from "../src/sources/open-library.ts";

const offline: typeof fetch = () => Promise.reject(new Error("Offline"));

const openLibrary = createOpenLibraryClient({
  queues: new ProviderQueues(),
  fetch: offline,
});

/** The services that find a Letterboxd link's film and a book, and Open Library's Source, with no network, for tests that ask for none, and an empty store of Share links. */
export const offlineLookups = {
  wikidata: createWikidataClient({ fetch: offline }),
  shortLinks: createShortLinks({ fetch: offline }),
  books: createBookLookup({
    client: openLibrary,
    editionCache: new MetadataCache<Edition | null>({ path: ":memory:" }),
  }),
  openLibrary: createOpenLibrarySources({ client: openLibrary }),
  shares: new ShareStore({ path: ":memory:" }),
};
