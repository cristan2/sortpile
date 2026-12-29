# The browser extension may read the page the user clicked on

ADR 0004 keeps the server from fetching pages of sites that forbid scraping or block bots, so Items from Letterboxd, Goodreads, IMDb and many stores often have no title, image or Price of their own. The browser extension reads one page, in the user's own browser, when the user clicks to save it. The page is already open, so nothing is fetched and no bot check is bypassed. This is allowed for every site, those three included. ADR 0004 still holds for everything the server does.

The limits:

- Only the page the user is on, and only on their click. Never in the background, never another tab.
- Only what the page says about itself (its structured data, Open Graph and `twitter:` tags, title and description), the addresses of its large images, for the user to pick one, and the text the user selected.
- It follows no link, and reads no list, profile or account page as a list of Items.
- It asks for no cookies and no access to all sites: the click gives access to that one page (`activeTab`).
- What it reads goes only to sortpile in the same browser. Neither our server nor anyone else gets it.

## Consequences

- Importing whole lists through the user's sign-in at a service is not covered. It needs an ADR of its own.
- For a site the server already knows, its lookup still comes first, so that an Item is the same however it was added. What the page said shows only without it.
