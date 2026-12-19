# sortpile

Gather things from anywhere (your Steam wishlist and library, GOG, Letterboxd, text and CSV files, any URL, plain text) into **Piles**, then sort them into **Lists** on your **Boards** by dragging. Local-first: your data stays in your browser.

Status: scaffold in place, implementation starting.

## Commands

Needs Node 26 or later.

```
npm install
npm run dev     # the web app
npm run dev:debug  # the same, in debug mode: the server's POST /api/inspect is on
npm run check   # typecheck, lint, tests
npm run e2e     # browser tests (Microsoft Edge)
```

The build plan is in [docs/BUILD_PLAN.md](docs/BUILD_PLAN.md).

Non-commercial. This product uses the TMDB API but is not endorsed or certified by TMDB.
