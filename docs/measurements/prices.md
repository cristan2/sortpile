# Prices: what stores give an automated fetch

SPEC §5.3, §5.7. Measured on 2026-12-12 while planning milestone I, from a machine in Romania. Each page was fetched once with the server's own `safeFetch` (its `User-Agent`, no cookies, at most 3 redirects, the first 1 MB), and only the page's own metadata was read: JSON-LD, `<meta>` tags, `itemprop` microdata and `<title>`. Stores change their pages; treat this as a snapshot.

## 1. Store pages

All 13 pages answered 200, none blocked the fetch.

| Store | Page | Title, image | Price | From | JSON-LD types |
|---|---|---|---|---|---|
| Steam | free game | yes | 0,00 EUR | `itemprop` microdata | none |
| Steam | full price | yes | 39,99 EUR | `itemprop` | none |
| Steam | −40% | yes ("Save 40% on …" in the title) | 35,99 EUR, no original price | `itemprop` | none |
| Fanatical | game | yes | none | | none |
| Fanatical | pick-and-mix bundle | `<title>` only | none | | none |
| GOG | −20% | yes | 38.65 RON, original 48.29 RON (`priceSpecification`, `StrikethroughPrice`) | JSON-LD `Offer` | Product, VideoGame, SoftwareApplication, Offer, AggregateRating, … |
| GOG | full price | yes | 59.59 RON | JSON-LD `Offer` | same |
| Humble | game, −10% and full price | yes | none | | none |
| Humble | game bundle, book bundle | yes | none | | none |
| eMAG | product, full price | yes | 45.99 RON | JSON-LD `Offer`, only after a lenient parse | Product, Offer, BreadcrumbList, … |
| eMAG | product, −6% | yes | 319.99 RON, no original price | JSON-LD `Offer` | Product, Offer, QAPage, AggregateRating, … |

- No page had `product:price:*`, `og:price:*` or `twitter:` price tags.
- A page's currency is the one it serves the server's location: GOG gave RON here, Steam's HTML EUR. In production the fly region decides it.
- Steam's microdata writes the decimal with a comma (`39,99`).
- One eMAG JSON-LD block holds a raw control character inside a string, so strict `JSON.parse` fails on it. Replacing control characters before parsing reads it.
- GOG pages are over 1 MB. Their JSON-LD comes before the cut. Its `sku` is the GOG product id.
- eMAG's HTML contains "captcha" only as a config flag; the page is the real one, so the word alone doesn't mean a bot wall.

## 2. Steam `IStoreBrowseService/GetItems`

The request of T2 (`docs/measurements/T2.md`), with `country_code` US, RO, DE and GB. The price comes by default in `best_purchase_option`:

```json
{
  "final_price_in_cents": "3599",
  "original_price_in_cents": "5999",
  "formatted_final_price": "35,99€",
  "formatted_original_price": "59,99€",
  "discount_pct": 40,
  "active_discounts": [{ "discount_amount": "2400", "discount_end_date": 1797530400 }],
  "lowest_recent_price_in_cents": "3599"
}
```

| Game | US | RO | DE | GB |
|---|---|---|---|---|
| free (`is_free: true`, no `best_purchase_option`) | free | free | free | free |
| full price | $39.99 | 39,99€ | 39,99€ | £35.99 |
| −40% | $35.99, was $59.99 | 35,99€, was 59,99€ | same as RO | £29.99, was £49.99 |

- There is no currency code. It shows only in the formatted strings, so the currency must come from the country: USD for US, EUR for RO and DE (Steam prices Romania in EUR), GBP for GB.
- Amounts differ by country, not only the currency.
- `original_price_in_cents` and `discount_pct` appear only during a discount. `lowest_recent_price_in_cents` (the EU 30-day lowest) appeared only for RO.

## 3. Other routes

- **GOG `api.gog.com/products/<id>`** has no prices at all. GOG's own site calls a public catalog JSON endpoint that takes a country and currency; not measured here (milestone G).
- **Fanatical** has no public API. Its partner data feed needs a key, and its MCP server's terms exclude price monitoring and automated non-AI clients. It looks products up by slug, not URL. Neither is usable by sortpile.
- **Humble** and **IsThereAnyDeal** are left to the I6 spike.
