// Prices (SPEC §5.7): which one an Item shows, and how it reads.
import { PRICE_MAX_AGE_MS } from "../api/previews.ts";
import { storeCountryOf } from "./countries.ts";
import type { State } from "./state.ts";
import type { Card, Item, Price, Timestamp } from "./types.ts";

/** What an Item's Price looks like where it shows (§5.7.4–§5.7.6). */
export interface ShownPrice {
  /** The Price to show: the Manual price when there is one, otherwise the fetched one. */
  readonly price: Price;
  /** Whether `price` is the Manual price. */
  readonly manual: boolean;
  /** The fetched Price kept beside a Manual price, to show struck through. */
  readonly fetched?: Price;
  /** Whether the fetched Price (shown or beside the Manual price) is older than `PRICE_MAX_AGE_MS`. */
  readonly stale: boolean;
  /** When the fetched Price was fetched for another Store country than the current one: its country (§5.7.6). It is `stale` too. */
  readonly otherCountry?: string;
}

/**
 * Whether any Pile the Item is in includes prices (§5.7.5): an Own pile always does, a Source's Pile when
 * the Source's "Include prices" is on.
 */
export function pricesIncluded(item: Item, sources: State["sources"]): boolean {
  return (
    item.ownPileId !== undefined ||
    item.origins.some(
      (origin) => sources[origin.sourceId]?.includePrices === true,
    )
  );
}

/**
 * The Price an Item shows (§5.7), or undefined for none. Every Type takes a Price, films included: a Manual price always shows, since the user
 * typed it, with the fetched Price beside it. A fetched Price shows only when a Pile the Item is in
 * includes prices. A fetched Price older than `PRICE_MAX_AGE_MS`, or fetched for a Store country other than
 * `country` (when given), is `stale`. Whether the Board shows prices at all (`Board.showPrices`) is the caller's.
 */
export function shownPrice(
  item: Item,
  state: Pick<State, "sources">,
  now: Timestamp,
  country?: string,
): ShownPrice | undefined {
  const fetched = pricesIncluded(item, state.sources)
    ? item.preview?.price
    : undefined;
  const otherCountry =
    fetched?.country !== undefined &&
    country !== undefined &&
    fetched.country !== country
      ? fetched.country
      : undefined;
  const stale =
    fetched !== undefined &&
    (now - fetched.fetchedAt > PRICE_MAX_AGE_MS || otherCountry !== undefined);
  const why = otherCountry === undefined ? {} : { otherCountry };
  if (item.manualPrice !== undefined) {
    return {
      price: item.manualPrice,
      manual: true,
      ...(fetched === undefined ? {} : { fetched }),
      stale,
      ...why,
    };
  }
  return fetched === undefined
    ? undefined
    : { price: fetched, manual: false, stale, ...why };
}

/** What a Price shows when it is zero: a free game (§5.7.1). */
export const FREE_PRICE_LABEL = "Free";

/** Whether a value is an amount in whole, non-negative minor units, as a Manual price takes (§5.7.1). */
export function isMinorAmount(value: unknown): value is number {
  return Number.isSafeInteger(value) && (value as number) >= 0;
}

/** Whether a value has the shape of an ISO 4217 currency code: three upper-case letters (§5.7.1). */
export function isCurrencyCode(value: unknown): value is string {
  return typeof value === "string" && /^[A-Z]{3}$/.test(value);
}

/** The minor units digits of a currency Intl doesn't know. */
const FALLBACK_CURRENCY_DIGITS = 2;

const digitsByCurrency = new Map<string, number>();

/** How many minor units digits a currency has: 2 for EUR (cents), 0 for JPY, 3 for KWD. */
export function currencyDigits(currency: string): number {
  let digits = digitsByCurrency.get(currency);
  if (digits === undefined) {
    try {
      digits =
        new Intl.NumberFormat("en", {
          style: "currency",
          currency,
        }).resolvedOptions().maximumFractionDigits ?? FALLBACK_CURRENCY_DIGITS;
    } catch {
      digits = FALLBACK_CURRENCY_DIGITS;
    }
    digitsByCurrency.set(currency, digits);
  }
  return digits;
}

/** An amount in major units (35.99) as whole minor units of the currency (3599), as a Price stores it. */
export function toMinorUnits(major: number, currency: string): number {
  return Math.round(major * 10 ** currencyDigits(currency));
}

/**
 * An amount in whole minor units, in major units with the currency's symbol in a locale's number format:
 * `35,99 €` in `ro-RO`, `$35.99` in `en-US`, and "Free" for 0 (§5.7.1). A currency Intl doesn't know
 * shows its code. Where the locale's symbol is only the code (EUR in `ro-RO`), the narrow symbol (`€`) is used.
 */
export function formatAmount(
  amount: number,
  currency: string,
  locale?: string,
): string {
  if (amount === 0) return FREE_PRICE_LABEL;
  return formatTotalAmount(amount, currency, locale);
}

/** An amount as `formatAmount` shows it, but a 0 reads as an amount, not "Free": what a List total shows (§7.6). */
export function formatTotalAmount(
  amount: number,
  currency: string,
  locale?: string,
): string {
  const digits = currencyDigits(currency);
  const major = amount / 10 ** digits;
  const format = currencyFormat(currency, locale);
  return format === undefined
    ? `${major.toFixed(digits)} ${currency}`
    : format.format(major);
}

/** One formatter per locale and currency, since a Board formats a Price on every Card it draws. */
const formats = new Map<string, Intl.NumberFormat | undefined>();

/** The currency's format in the locale, with the narrow symbol where its symbol is only the code; undefined when Intl refuses it. */
function currencyFormat(
  currency: string,
  locale: string | undefined,
): Intl.NumberFormat | undefined {
  const key = `${locale ?? ""}|${currency}`;
  if (formats.has(key)) return formats.get(key);
  let format: Intl.NumberFormat | undefined;
  try {
    format = new Intl.NumberFormat(locale, { style: "currency", currency });
    const named = format
      .formatToParts(1)
      .some((part) => part.type === "currency" && part.value === currency);
    if (named) {
      format = new Intl.NumberFormat(locale, {
        style: "currency",
        currency,
        currencyDisplay: "narrowSymbol",
      });
    }
  } catch {
    format = undefined;
  }
  formats.set(key, format);
  return format;
}

/** A Price's amount, as `formatAmount` shows it. */
export function formatPrice(price: Price, locale?: string): string {
  return formatAmount(price.amount, price.currency, locale);
}

/** The discount a Price shows, in whole percent (40 for `−40%`), or undefined when there is none. */
export function discountPercent(price: Price): number | undefined {
  const { amount, originalAmount } = price;
  if (originalAmount === undefined || originalAmount <= amount)
    return undefined;
  return Math.round(((originalAmount - amount) / originalAmount) * 100);
}

/** One currency's part of a List total: whole minor units. */
export interface CurrencyTotal {
  readonly currency: string;
  readonly amount: number;
}

export interface ListTotal {
  readonly totals: CurrencyTotal[];
  /** How many Checked Cards show a Price, which `totals` leaves out. */
  readonly leftOut: number;
}

/**
 * The List total (§7.6) of the Cards a List shows: the Price each shows (`shownPrice`, zero, stale and
 * other-country ones included) added up per currency, with no conversion. A Checked Card's is left out
 * (§7.8). Ordered with `country`'s currency first (when given), then the rest by code. When every Card
 * that shows a Price is Checked, `totals` is one zero, in the currency of theirs that this order puts first;
 * it is empty when no Card shows a Price.
 */
export function listTotal(
  cards: Iterable<{
    readonly card: Pick<Card, "checked">;
    readonly item: Item;
  }>,
  state: Pick<State, "sources">,
  now: Timestamp,
  country?: string,
): ListTotal {
  const totals = new Map<string, number>();
  const leftOutCurrencies = new Set<string>();
  let leftOut = 0;
  for (const { card, item } of cards) {
    const shown = shownPrice(item, state, now, country);
    if (shown === undefined) continue;
    const { currency, amount } = shown.price;
    if (card.checked) {
      leftOut++;
      leftOutCurrencies.add(currency);
      continue;
    }
    totals.set(currency, (totals.get(currency) ?? 0) + amount);
  }
  const first =
    country === undefined ? undefined : storeCountryOf(country).currency;
  const inOrder = (currencies: Iterable<string>) =>
    [...currencies].sort(
      (a, b) =>
        Number(b === first) - Number(a === first) ||
        (a < b ? -1 : a > b ? 1 : 0),
    );
  const currencies =
    totals.size > 0
      ? inOrder(totals.keys())
      : inOrder(leftOutCurrencies).slice(0, 1);
  return {
    totals: currencies.map((currency) => ({
      currency,
      amount: totals.get(currency) ?? 0,
    })),
    leftOut,
  };
}

/** A List total as it reads in the header: `35,99 € + 120,00 lei`. */
export function formatListTotal(
  total: readonly CurrencyTotal[],
  locale?: string,
): string {
  return total
    .map(({ amount, currency }) => formatTotalAmount(amount, currency, locale))
    .join(" + ");
}

/** An amount in whole minor units as a Price field shows it, in major units: `35.99` for 3599 EUR. */
export function majorAmountText(amount: number, currency: string): string {
  const digits = currencyDigits(currency);
  return (amount / 10 ** digits).toFixed(digits);
}

/**
 * The amount typed in a Price field, in major units (`35.99` or `35,99`), as whole minor units of
 * `currency`: 3599 for EUR. Undefined for anything else: a negative amount, more decimals than the currency
 * has, or an amount too large to keep exactly.
 */
export function parseMinorAmount(
  text: string,
  currency: string,
): number | undefined {
  const match = /^(\d+)(?:[.,](\d+))?$/.exec(text.trim());
  if (match === null) return undefined;
  const [, whole = "", fraction = ""] = match;
  const digits = currencyDigits(currency);
  if (fraction.length > digits) return undefined;
  const minor = Number(whole + fraction.padEnd(digits, "0"));
  return Number.isSafeInteger(minor) ? minor : undefined;
}
