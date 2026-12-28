# I3b · Prices on screen: the Card face, the Show/Hide prices toggle and the editor

**Done:** 2026-12-12

- **Goal:** the owner sees Prices on Cards and Pile rows, types a Manual price, hides prices per Board, and chooses the Store country and "Include prices" (§5.7, §7.1–§7.3). The layout is the one the owner chose while planning milestone I.
- **Model:** Opus. The Card face changes, and the B8 performance budget must hold.
- **Where to look:**
  - `packages/web/src/components/CardView.svelte`, `PileItem.svelte`: the faces, normal and compact; `packages/web/src/previews/face.svelte.ts`.
  - `packages/web/src/components/TopBar.svelte`: the Compact toggle, which the new toggle sits next to.
  - `packages/web/src/components/CardEditor.svelte`: the Item section (I2 added the custom Metadata URL and manual preview there).
  - `packages/web/src/components/SourceDialog.svelte`: the import options.
  - `packages/web/src/components/BoardsMenu.svelte`, `DataCommands.svelte`: where settings live; `packages/web/src/state/store.svelte.ts`: Settings.
  - `packages/core`: `shownPrice`, the Price formatter, the Store country table (I3a).
  - `packages/web/e2e/cards.test.ts`, `piles.test.ts`, `performance.test.ts` (B8).
  - `docs/SPEC.md` §5.7, §7.1, §7.2, §7.3.
- **Do:**
  1. Lay out the normal Card face left to right: the `#N` Rank-on-list badge, the image, the title over the site and rating line, then the Price on the right with its discount (`−40%`, in the success colour) under it (§7.3). Reserve no room for a Price when there is none.
  2. Make the compact face one line: badge, title, and the final Price on the right, without the discount.
  3. Show the open Pile's rows with the Price and discount on the right (§7.2).
  4. Mark a Manual price with a small pencil icon before it, tooltip "Your price". When there's also a fetched Price, show it under the Manual price, struck through and muted, with the tooltip "Fetched: <price> (<date>)", on the normal face only.
  5. Show a fetched Price older than the price age muted, with a clock icon and the tooltip "Price from <date>. Couldn't update it." I4 re-fetches stale Prices on load, so this shows only while that fails.
  6. Add a "Show prices" toggle to the top bar next to Compact. It sets the active Board's `showPrices`, undoably. While it's off, no Price shows on the Board or in the Piles panel.
  7. Add "Price" to the Item section of the editor: an amount in major units and a currency chosen from the currencies of the Store country table, defaulting to the Store country's. Saving sets `manualPrice`. Add "Clear manual price".
  8. Add "Include prices" to the Source dialog and Source settings, with the defaults of I3a. Don't offer it for the Letterboxd kinds.
  9. Add the Store country setting where the app's settings are, chosen from the table by name. Fill it from the browser's locale on load when it's missing (I3a, Do 2).
  10. Format Prices with the browser's locale.
  11. Test with e2e tests: a Card shows a fetched Price with its discount; a Manual price shows the pencil and the struck fetched Price; compact shows the final Price; the toggle hides them all; a Source with "Include prices" off shows none. Keep the B8 tests green.
- **Done when:**
  - [x] The faces match Do 1–5.
  - [x] The toggle hides and shows every Price on the Board and in the Piles panel, and undoes.
  - [x] A Manual price can be typed and cleared.
  - [x] "Include prices" and the Store country can be set.
  - [x] The B8 performance tests stay green.
  - [x] `npm run check` and `npm run e2e` pass.
- **Notes:**
  - The faces read the Price through `previews/price.ts` (`priceFace`), which formats in the browser's locale, and draw it with `PriceView.svelte`, shared by Cards and Pile rows. A Card and a row read `store.showPrices`, the active Board's toggle; with no Board open, prices show.
  - The stale clock shows only on a fetched Price that is the one shown. Beside a Manual price the struck fetched Price is muted already, and its tooltip stays "Fetched: <price> (<date>)".
  - The Manual price is offered for every Item, Plain-text ones too, since a Manual price always shows (§5.7.5). A blank amount clears it, and the editor takes `35.99` or `35,99`. Its currency defaults to the Store country's.
  - The Store country sits in the boards menu, under Theme. `Session.fillStoreCountry` takes the first of `navigator.languages` the table knows, else the United States, once, on load. It isn't sent to the server yet: that is I4's.
  - The badge now leads the Card, before the image, so a Plain-text Card with no note has an empty details line.
  - The B8 seed gives Prices to half the URL Items; the render median rose from about 127 to 140–150 ms (`docs/measurements/B8.md`).
