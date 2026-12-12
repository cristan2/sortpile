// Prices (SPEC §5.7): which one an Item shows, and how it reads.
import { PRICE_MAX_AGE_MS } from "../api/previews.ts";
import type { State } from "./state.ts";
import type { Item, Price, Timestamp } from "./types.ts";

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
}

/**
 * Whether any Pile the Item is in includes prices (§5.7.5): My pile always does, a Source's Pile when
 * the Source's "Include prices" is on.
 */
export function pricesIncluded(item: Item, sources: State["sources"]): boolean {
  return (
    item.inMyPile ||
    item.origins.some(
      (origin) => sources[origin.sourceId]?.includePrices === true,
    )
  );
}

/**
 * The Price an Item shows (§5.7), or undefined for none. A Manual price always shows, since the user
 * typed it, with the fetched Price beside it. A fetched Price shows only when a Pile the Item is in
 * includes prices. Whether the Board shows prices at all (`Board.showPrices`) is the caller's.
 */
export function shownPrice(
  item: Item,
  state: Pick<State, "sources">,
  now: Timestamp,
): ShownPrice | undefined {
  const fetched = pricesIncluded(item, state.sources)
    ? item.preview?.price
    : undefined;
  const stale =
    fetched !== undefined && now - fetched.fetchedAt > PRICE_MAX_AGE_MS;
  if (item.manualPrice !== undefined) {
    return {
      price: item.manualPrice,
      manual: true,
      ...(fetched === undefined ? {} : { fetched }),
      stale,
    };
  }
  return fetched === undefined
    ? undefined
    : { price: fetched, manual: false, stale };
}

/** What a Price shows when it is zero: a free game (§5.7.1). */
export const FREE_PRICE_LABEL = "Free";

/** How many minor units digits a currency has: 2 for EUR (cents), 0 for JPY, 3 for KWD. */
export function currencyDigits(currency: string): number {
  try {
    return (
      new Intl.NumberFormat("en", {
        style: "currency",
        currency,
      }).resolvedOptions().maximumFractionDigits ?? 2
    );
  } catch {
    return 2;
  }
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
  const digits = currencyDigits(currency);
  const major = amount / 10 ** digits;
  try {
    const symbol = new Intl.NumberFormat(locale, {
      style: "currency",
      currency,
    });
    const named = symbol
      .formatToParts(major)
      .some((part) => part.type === "currency" && part.value === currency);
    if (!named) return symbol.format(major);
    return new Intl.NumberFormat(locale, {
      style: "currency",
      currency,
      currencyDisplay: "narrowSymbol",
    }).format(major);
  } catch {
    return `${major.toFixed(digits)} ${currency}`;
  }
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
