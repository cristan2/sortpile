// The Store countries of SPEC §5.7.3: where Steam sells, and the currency it prices each one in.

/** A country a store can be asked for Prices in. */
export interface StoreCountry {
  /** ISO 3166-1 alpha-2, upper case. */
  readonly code: string;
  /** Its English name. */
  readonly name: string;
  /** The ISO 4217 currency Steam prices it in. */
  readonly currency: string;
}

/**
 * Steam's store countries and the currency of each, by name. Steam's `GetItems` answer names no currency,
 * so this table is the only source of a Steam Price's currency (measurements/prices.md §2). US, RO, DE and
 * GB were measured; the rest follow Steam's list of supported currencies, where every country of a
 * regional pricing group (Latin America, Middle East and North Africa, CIS, South Asia) pays in USD.
 */
export const STORE_COUNTRIES: readonly StoreCountry[] = [
  ["AE", "United Arab Emirates", "AED"],
  ["AR", "Argentina", "USD"],
  ["AT", "Austria", "EUR"],
  ["AU", "Australia", "AUD"],
  ["AZ", "Azerbaijan", "USD"],
  ["BD", "Bangladesh", "USD"],
  ["BE", "Belgium", "EUR"],
  ["BG", "Bulgaria", "EUR"],
  ["BO", "Bolivia", "USD"],
  ["BR", "Brazil", "BRL"],
  ["BY", "Belarus", "USD"],
  ["CA", "Canada", "CAD"],
  ["CH", "Switzerland", "CHF"],
  ["CL", "Chile", "CLP"],
  ["CN", "China", "CNY"],
  ["CO", "Colombia", "COP"],
  ["CR", "Costa Rica", "CRC"],
  ["CY", "Cyprus", "EUR"],
  ["CZ", "Czechia", "EUR"],
  ["DE", "Germany", "EUR"],
  ["DK", "Denmark", "EUR"],
  ["DZ", "Algeria", "USD"],
  ["EC", "Ecuador", "USD"],
  ["EE", "Estonia", "EUR"],
  ["EG", "Egypt", "USD"],
  ["ES", "Spain", "EUR"],
  ["FI", "Finland", "EUR"],
  ["FR", "France", "EUR"],
  ["GB", "United Kingdom", "GBP"],
  ["GE", "Georgia", "USD"],
  ["GR", "Greece", "EUR"],
  ["HK", "Hong Kong", "HKD"],
  ["HR", "Croatia", "EUR"],
  ["HU", "Hungary", "EUR"],
  ["ID", "Indonesia", "IDR"],
  ["IE", "Ireland", "EUR"],
  ["IL", "Israel", "ILS"],
  ["IN", "India", "INR"],
  ["IS", "Iceland", "EUR"],
  ["IT", "Italy", "EUR"],
  ["JO", "Jordan", "USD"],
  ["JP", "Japan", "JPY"],
  ["KR", "South Korea", "KRW"],
  ["KW", "Kuwait", "KWD"],
  ["KZ", "Kazakhstan", "KZT"],
  ["LI", "Liechtenstein", "CHF"],
  ["LT", "Lithuania", "EUR"],
  ["LU", "Luxembourg", "EUR"],
  ["LV", "Latvia", "EUR"],
  ["MA", "Morocco", "USD"],
  ["MT", "Malta", "EUR"],
  ["MX", "Mexico", "MXN"],
  ["MY", "Malaysia", "MYR"],
  ["NL", "Netherlands", "EUR"],
  ["NO", "Norway", "NOK"],
  ["NZ", "New Zealand", "NZD"],
  ["PE", "Peru", "PEN"],
  ["PH", "Philippines", "PHP"],
  ["PK", "Pakistan", "USD"],
  ["PL", "Poland", "PLN"],
  ["PT", "Portugal", "EUR"],
  ["PY", "Paraguay", "USD"],
  ["QA", "Qatar", "QAR"],
  ["RO", "Romania", "EUR"],
  ["RU", "Russia", "RUB"],
  ["SA", "Saudi Arabia", "SAR"],
  ["SE", "Sweden", "EUR"],
  ["SG", "Singapore", "SGD"],
  ["SI", "Slovenia", "EUR"],
  ["SK", "Slovakia", "EUR"],
  ["TH", "Thailand", "THB"],
  ["TR", "Türkiye", "USD"],
  ["TW", "Taiwan", "TWD"],
  ["UA", "Ukraine", "UAH"],
  ["US", "United States", "USD"],
  ["UY", "Uruguay", "UYU"],
  ["VN", "Vietnam", "VND"],
  ["ZA", "South Africa", "ZAR"],
].map(([code, name, currency]) => ({
  code: code!,
  name: name!,
  currency: currency!,
}));

/** The Store country an unknown code falls back to. */
export const FALLBACK_STORE_COUNTRY_CODE = "US";

const byCode = new Map(STORE_COUNTRIES.map((c) => [c.code, c]));

/** Whether a value is a two-letter country code in upper case: all a request may carry (ADR 0002). */
export function isCountryCode(value: unknown): value is string {
  return typeof value === "string" && /^[A-Z]{2}$/.test(value);
}

/** The Store country with this code, or the United States for an unknown or missing one. */
export function storeCountryOf(code: string | undefined): StoreCountry {
  return (
    (code === undefined ? undefined : byCode.get(code.toUpperCase())) ??
    byCode.get(FALLBACK_STORE_COUNTRY_CODE)!
  );
}

/**
 * The Store country a locale names, such as `RO` for `ro-RO`, or undefined when its region is none of
 * the table's. A locale without a region gets its likeliest one (`de` is `DE`).
 */
export function storeCountryOfLocale(locale: string): string | undefined {
  let region: string | undefined;
  try {
    region = new Intl.Locale(locale).maximize().region;
  } catch {
    return undefined;
  }
  return region !== undefined && byCode.has(region) ? region : undefined;
}
