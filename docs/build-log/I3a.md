# I3a · Prices in core: Manual price, Include prices, Show prices and the Store country

- **Goal:** core holds everything §5.7 needs, so the screens (I3b) and Steam's prices (I4) can build on it: an Item's Manual price, a Source's "Include prices", a Board's "Show prices", the Store country with its currency, and the rule for which Price an Item shows.
- **Model:** Opus. A schema migration and the rules of which Price shows leave design in it.
- **Where to look:**
  - `packages/core/src/model/types.ts`: `Price` and `Preview.price` (I1), `Item`, `Source`, `Board`, `Settings`.
  - `packages/core/src/model/item.ts`: the helpers the faces use, such as the effective preview.
  - `packages/core/src/ops/operation.ts`, `apply.ts`: `editItem`, `setBoardCompact`, `setSourceOptions`, `applyImportOptions`; `itemOptions.ts`: the import options' defaults per kind.
  - `packages/core/src/storage/schema.ts`: the schema version and migrations; `backup/validate.ts`, `backup.test.ts`.
  - `packages/core/src/api/previews.ts`: `PreviewsRequest`, `PREVIEW_MAX_AGE_MS`.
  - `docs/measurements/prices.md`: Steam's currencies by country.
  - `docs/SPEC.md` §2, §5.7, §12.2, §12.3.
- **Do:**
  1. Add `manualPrice?: Price` to `Item` (its `fetchedAt` is when it was typed), `includePrices` to the Source's import options, `showPrices` to `Board`, and `storeCountry` to `Settings`.
  2. Write a migration that sets `includePrices` on every Source (on for `steam-wishlist`, off for every other kind), `showPrices = true` on every Board, and `storeCountry` from nothing: the web app fills it from the browser's locale on load when it's missing, since core can't read the locale.
  3. Default `includePrices` for new Sources in `itemOptions.ts`: on for `steam-wishlist`, off for `steam-library`, and not offered (off) for the Letterboxd kinds.
  4. Add core's table of Store countries: ISO 3166 code, name and the currency Steam prices it in (EUR for RO and DE, GBP for GB, USD for US, and the rest of Steam's store countries). It is the only source of a Steam Price's currency. Export a lookup that falls back to US for an unknown code.
  5. Add `shownPrice(item, state)`: the Manual price if set, otherwise `preview.price`, or nothing when no Pile the Item is in includes prices. My pile always includes them. Also return the fetched Price beside a Manual price, so I3b can show it struck through, and whether the fetched Price is older than the price age.
  6. Add a named constant `PRICE_MAX_AGE_MS`, 1 day *(default)*, next to `PREVIEW_MAX_AGE_MS`.
  7. Add the operations: `editItem` takes `manualPrice` (set or cleared), `setBoardShowPrices` mirrors `setBoardCompact`, and `setSourceOptions` / `applyImportOptions` carry `includePrices`. Each is undoable.
  8. Add `country?` to `PreviewsRequest`, as a two-letter code, validated where the server parses the request.
  9. Add a formatter that shows a Price in major units with its currency, in a given locale: `35,99 €`, and "Free" for 0. It uses `Intl.NumberFormat`, which core may use (it isn't browser-only).
  10. Test the migration, the Backup round trip, `shownPrice` (Manual price, fetched, no Pile including prices, My pile) and the operations' undo.
- **Done when:**
  - [ ] An older Backup restores with the new fields set as in Do 2.
  - [ ] `shownPrice` follows §5.7.4 and §5.7.5.
  - [ ] The new operations undo and redo.
  - [ ] `npm run check` passes.
- **Notes:**
