# User data lives in the browser; the server keeps none

Boards, Lists, Cards, Piles and Items are stored in the browser's IndexedDB, behind a small storage interface. The server exists only because browsers cannot fetch Sources and previews themselves (cross-origin rules, secret API keys). It keeps no user data. Its one store is a SQLite cache of metadata shared by all users, so popular Items are fetched once and providers' rate limits are respected.

## Considered Options

- **localStorage** (as in the Nullboard-based board): capped at about 5 MB, which the predecessor already ran into.
- **SQLite in the browser** (sqlite-wasm on OPFS): about 1 MB of WASM, needs a worker, and some setups need special cross-origin headers. Too heavy for the gain.
- **User data on the server in SQLite**: needs user identity, i.e. accounts, which belong to a later phase. Adding it now would mean keeping two storage systems in step.

## Consequences

Data is per browser and is lost if the user clears site data. That is why Backup is part of the first milestone, and why the app asks for persistent storage (`navigator.storage.persist()`). Accounts later add a server implementation of the same storage interface. Sync (ADR 0008) copies the data to the user's own Dropbox without the server. ADR 0011 makes one exception: the server keeps an encrypted copy, which it can't read, of a Board the user shares, for a week at most.
