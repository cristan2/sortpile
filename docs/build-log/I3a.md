# I3a · Prices in core: Manual price, Include prices, Show prices and the Store country

**Done:** 2026-12-12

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
  - [x] An older Backup restores with the new fields set as in Do 2.
  - [x] `shownPrice` follows §5.7.4 and §5.7.5.
  - [x] The new operations undo and redo.
  - [x] `npm run check` passes.
- **Notes:**
  - A Manual price always shows, even where no Pile the Item is in includes prices: the gate of §5.7.5 applies to fetched Prices, since the owner typed this one. The fetched Price beside it follows the gate. The owner confirmed this, and SPEC §5.7.5 now says so; the Board's Show/Hide prices toggle still hides it (I3b).
  - "Include prices" stays on the Source and is read as Prices show, so `applyImportOptions` gives Items nothing for it. `addSource` and `setSourceOptions` refuse it on for the Letterboxd kinds; every other kind offers it, off by default except the Steam wishlist.
  - The country table: US, RO, DE and GB are measured; the rest follow Steam's supported currencies, with the regional USD groups (Latin America, MENA, CIS, South Asia) in USD. I4 may correct entries as it measures more.
  - A Price's minor units follow Intl's digits for its currency (JPY 0, KWD 3). Whether Steam's `*_in_cents` agrees for zero-digit currencies is I4's to check.
  - The formatter shows the narrow symbol where the locale's symbol is only the code (`35,99 €` rather than `35,99 EUR` in `ro-RO`). `storeCountryOfLocale` is there for I3b's fill on load.
