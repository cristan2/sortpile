# No scraping; use the user's file exports instead

We never scrape HTML from sites whose terms forbid it or that block bots, even when it would be easier for the user. Where a service has no usable API, the Source reads the export file the user downloads from that service. Letterboxd is the first case: its API is not granted to personal projects, it has no watchlist feeds, and its pages sit behind Cloudflare, so Letterboxd Sources read the user's data-export ZIP. Allowed: official APIs, and the public JSON endpoints a service's own website calls for public profiles (Steam, GOG). Those endpoints are undocumented and may break, so each such Source must fail with a clear message rather than silently.

A hand-added film link is not scraped either: its id is looked up elsewhere, an IMDb id through TMDB's API and a Letterboxd slug through Wikidata's public query service (F16). The one request made to Letterboxd for it is to a `boxd.it` short link, which hides the slug. We read the address it redirects to, as any link expander does, and never follow it, so no Letterboxd page is fetched and no bot check is bypassed. If `boxd.it` starts to refuse us, short links go back to showing the warning of SPEC §7.3.

This is about what the server fetches. What the browser extension may read, of the page the user has open, is in ADR 0009.
