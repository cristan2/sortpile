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
 * The countries whose Steam Prices differ from the United States', and the currency of each. Steam's
 * `GetItems` answer names no currency, so this table is the only source of a Steam Price's currency.
 *
 * Steam prices a country in its own currency when it supports that currency, otherwise in USD, except
 * that countries in Europe pay EUR (Steamworks' "Supported Currencies"). Four regional groups (CIS, Latin
 * America, Middle East and North Africa, South Asia) pay their own, lower USD prices. Every other country
 * pays the standard USD prices, the United States', which is what `storeCountryOf` falls back to; they are
 * left out. Every row was measured on 2026-12-12 (measurements/prices.md §4).
 */
export const STORE_COUNTRIES: readonly StoreCountry[] = [
  ["AD", "Andorra", "EUR"],
  ["AE", "United Arab Emirates", "AED"],
  ["AL", "Albania", "EUR"],
  ["AM", "Armenia", "USD"],
  ["AR", "Argentina", "USD"],
  ["AT", "Austria", "EUR"],
  ["AU", "Australia", "AUD"],
  ["AZ", "Azerbaijan", "USD"],
  ["BA", "Bosnia and Herzegovina", "EUR"],
  ["BD", "Bangladesh", "USD"],
  ["BE", "Belgium", "EUR"],
  ["BG", "Bulgaria", "EUR"],
  ["BH", "Bahrain", "USD"],
  ["BO", "Bolivia", "USD"],
  ["BR", "Brazil", "BRL"],
  ["BT", "Bhutan", "USD"],
  ["BY", "Belarus", "USD"],
  ["BZ", "Belize", "USD"],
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
  ["GT", "Guatemala", "USD"],
  ["GY", "Guyana", "USD"],
  ["HK", "Hong Kong", "HKD"],
  ["HN", "Honduras", "USD"],
  ["HR", "Croatia", "EUR"],
  ["HU", "Hungary", "EUR"],
  ["ID", "Indonesia", "IDR"],
  ["IE", "Ireland", "EUR"],
  ["IL", "Israel", "ILS"],
  ["IN", "India", "INR"],
  ["IQ", "Iraq", "USD"],
  ["IS", "Iceland", "USD"],
  ["IT", "Italy", "EUR"],
  ["JO", "Jordan", "USD"],
  ["JP", "Japan", "JPY"],
  ["KG", "Kyrgyzstan", "USD"],
  ["KR", "South Korea", "KRW"],
  ["KW", "Kuwait", "KWD"],
  ["KZ", "Kazakhstan", "KZT"],
  ["LB", "Lebanon", "USD"],
  ["LI", "Liechtenstein", "CHF"],
  ["LK", "Sri Lanka", "USD"],
  ["LT", "Lithuania", "EUR"],
  ["LU", "Luxembourg", "EUR"],
  ["LV", "Latvia", "EUR"],
  ["LY", "Libya", "USD"],
  ["MA", "Morocco", "USD"],
  ["MC", "Monaco", "EUR"],
  ["MD", "Moldova", "USD"],
  ["ME", "Montenegro", "EUR"],
  ["MK", "North Macedonia", "EUR"],
  ["MT", "Malta", "EUR"],
  ["MX", "Mexico", "MXN"],
  ["MY", "Malaysia", "MYR"],
  ["NI", "Nicaragua", "USD"],
  ["NL", "Netherlands", "EUR"],
  ["NO", "Norway", "NOK"],
  ["NP", "Nepal", "USD"],
  ["NZ", "New Zealand", "NZD"],
  ["OM", "Oman", "USD"],
  ["PA", "Panama", "USD"],
  ["PE", "Peru", "PEN"],
  ["PH", "Philippines", "PHP"],
  ["PK", "Pakistan", "USD"],
  ["PL", "Poland", "PLN"],
  ["PS", "Palestine", "USD"],
  ["PT", "Portugal", "EUR"],
  ["PY", "Paraguay", "USD"],
  ["QA", "Qatar", "QAR"],
  ["RO", "Romania", "EUR"],
  ["RS", "Serbia", "EUR"],
  ["RU", "Russia", "RUB"],
  ["SA", "Saudi Arabia", "SAR"],
  ["SD", "Sudan", "USD"],
  ["SE", "Sweden", "EUR"],
  ["SG", "Singapore", "SGD"],
  ["SI", "Slovenia", "EUR"],
  ["SK", "Slovakia", "EUR"],
  ["SM", "San Marino", "EUR"],
  ["SR", "Suriname", "USD"],
  ["SV", "El Salvador", "USD"],
  ["TH", "Thailand", "THB"],
  ["TJ", "Tajikistan", "USD"],
  ["TM", "Turkmenistan", "USD"],
  ["TN", "Tunisia", "USD"],
  ["TR", "Türkiye", "USD"],
  ["TW", "Taiwan", "TWD"],
  ["UA", "Ukraine", "UAH"],
  ["US", "United States", "USD"],
  ["UY", "Uruguay", "UYU"],
  ["UZ", "Uzbekistan", "USD"],
  ["VA", "Vatican City", "EUR"],
  ["VE", "Venezuela", "USD"],
  ["VN", "Vietnam", "VND"],
  ["YE", "Yemen", "USD"],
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

/** The name of the Store country with this code, or undefined when the table lacks it. */
export function storeCountryName(code: string): string | undefined {
  return byCode.get(code)?.name;
}

/**
 * The Store country with this code, or the United States for an unknown or missing one: a country the
 * table leaves out pays the standard USD prices, as the United States does.
 */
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

/**
 * The Store country a previews request carries (§5.7.3): the setting, or until it is set the browser
 * locale's country, or else the fallback.
 */
export function storeCountryCode(
  setting: string | undefined,
  locale: string | undefined,
): string {
  if (setting !== undefined) return storeCountryOf(setting).code;
  return (
    (locale === undefined ? undefined : storeCountryOfLocale(locale)) ??
    FALLBACK_STORE_COUNTRY_CODE
  );
}
