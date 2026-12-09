# F1b · Spike: TMDB exact match

- **Goal:** the match rate and the kinds of miss of §5.5.4's exact rule on the owner's films, with zero wrong matches, recorded where F3 will read them (§5.5.4, §12.2). Split from F1, which had no `TMDB_TOKEN`.
- **Model:** Opus. It's an investigation whose outcome may change §5.5.4's rule. The owner reviews the findings.
- **Where to look:**
  - `docs/measurements/F1.md`: the export's columns, the feed's fields, and §5's notes for this step.
  - `docs/build-log/F1.md`, Do item 5: the original instruction, repeated below.
  - `docs/SPEC.md` §5.5.4, §12.2, §12.4.
  - The owner's own export ZIP, username and `TMDB_TOKEN`, given at run time. Never commit them or anything derived from them.
- **Do:**
  1. Write a throwaway script (`scripts/spikes/tmdb-match.ts`, not committed) that reads `watchlist.csv` and `watched.csv` from the owner's ZIP and the `tmdb:movieId`s from their feed, and caches TMDB responses on disk so a re-run costs nothing.
  2. Run §5.5.4's rule over every distinct `Name` + `Year`: `/search/movie` with `query` and `year`, accepted only when exactly one result's `title` matches case-insensitively.
     - Report the match rate and the kinds of miss: no results, several results with the same title, foreign titles (`original_title` only), punctuation or diacritics, a year off by one, remakes.
     - Treat the feed's `tmdb:movieId` as ground truth and count wrong matches. Also flag accepted matches whose `release_date` year differs from the row's by more than one.
     - Compare `year` with `primary_release_year`.
     - Propose a change to the rule only if it keeps wrong matches at zero on that sample, e.g. also accepting `original_title`, or folding typographic punctuation.
  3. Save trimmed TMDB responses in `packages/server/test/fixtures/tmdb/`, for well-known films that show each case F3 tests. Name them `search-<slug>.json`, `find-<tt-id>.json`, `configuration.json`, and `movie-details-<id>.json` for movie details, so they never clash with F2's `movie-<id>.json`.
  4. Add the findings as §5 of `docs/measurements/F1.md`. Update SPEC §5.5.4, and F3's Where to look and Do item 5, where they differ.
- **Done when:**
  - [ ] `docs/measurements/F1.md` §5 answers item 2.
  - [ ] The TMDB fixtures are committed, with no data of the owner's.
  - [ ] The owner has reviewed the findings.
- **Notes:**
