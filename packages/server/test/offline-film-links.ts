import { createShortLinks } from "../src/providers/letterboxd/short-links.ts";
import { createWikidataClient } from "../src/providers/wikidata/client.ts";

const offline: typeof fetch = () => Promise.reject(new Error("Offline"));

/** The services that find a Letterboxd link's film, with no network, for tests that ask for none. */
export const offlineFilmLinks = {
  wikidata: createWikidataClient({ fetch: offline }),
  shortLinks: createShortLinks({ fetch: offline }),
};
