import { MetadataCache } from "../src/cache.ts";
import { createShortLinks } from "../src/providers/letterboxd/short-links.ts";
import {
  createBookLookup,
  type Edition,
} from "../src/providers/openlibrary/books.ts";
import { createOpenLibraryClient } from "../src/providers/openlibrary/client.ts";
import { createWikidataClient } from "../src/providers/wikidata/client.ts";
import { ProviderQueues } from "../src/queue.ts";

const offline: typeof fetch = () => Promise.reject(new Error("Offline"));

/** The services that find a Letterboxd link's film and a book, with no network, for tests that ask for none. */
export const offlineLookups = {
  wikidata: createWikidataClient({ fetch: offline }),
  shortLinks: createShortLinks({ fetch: offline }),
  books: createBookLookup({
    client: createOpenLibraryClient({
      queues: new ProviderQueues(),
      fetch: offline,
    }),
    editionCache: new MetadataCache<Edition | null>({ path: ":memory:" }),
  }),
};
