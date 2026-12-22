import {
  currencyDigits,
  discountPercent,
  formatPrice,
  shownPrice,
  storeCountryName,
  type Item,
  type Price,
  type ShownPrice,
  type State,
  type Timestamp,
} from "@sortpile/core";

/** How a Price shows on a Card and a Pile row (§5.7, §7.2, §7.3), in the browser's locale. */
export interface PriceFace {
  /** The Price shown: `35,99 €`, or "Free". */
  readonly text: string;
  /** Whether it is the Manual price, which shows a pencil with the tooltip "Your price". */
  readonly manual: boolean;
  /** Its discount, such as `−40%`, when the store shows one. */
  readonly discount?: string;
  /** The fetched Price beside a Manual price, struck through on the normal face. */
  readonly fetched?: { readonly text: string; readonly title: string };
  /** When the fetched Price shown is older than the price age: the tooltip of its clock (§5.7.6). */
  readonly stale?: string;
}

/** What the Prices of a List's Cards are worked out from, beside each Item. */
export interface PriceContext {
  readonly sources: State["sources"];
  /** The store country, as its code. */
  readonly country: string;
}

/** The minus sign of a discount: `−40%`, not a hyphen. */
const MINUS = "−";

/** A Price's date, as the tooltips give it. */
function dateOf(time: Timestamp, locale: string | undefined): string {
  return new Date(time).toLocaleDateString(locale);
}

/** A Price's discount as it shows, or undefined for none. */
export function discountText(price: Price): string | undefined {
  const percent = discountPercent(price);
  return percent === undefined ? undefined : `${MINUS}${percent}%`;
}

/**
 * What the faces show for an Item's Price, or undefined for none. `locale` undefined is the browser's.
 * Whether the Board shows prices at all is the caller's.
 */
export function priceFace(
  shown: ShownPrice | undefined,
  locale?: string,
): PriceFace | undefined {
  if (shown === undefined) return undefined;
  const { price, manual, fetched, stale } = shown;
  const discount = discountText(price);
  return {
    text: formatPrice(price, locale),
    manual,
    ...(discount === undefined ? {} : { discount }),
    ...(fetched === undefined
      ? {}
      : {
          fetched: {
            text: formatPrice(fetched, locale),
            title: `Fetched: ${formatPrice(fetched, locale)} (${dateOf(fetched.fetchedAt, locale)})`,
          },
        }),
    ...(stale && !manual
      ? {
          stale:
            shown.otherCountry === undefined
              ? `Price from ${dateOf(price.fetchedAt, locale)}. Couldn't update it.`
              : `Price for ${storeCountryName(shown.otherCountry) ?? shown.otherCountry} from ${dateOf(price.fetchedAt, locale)}. Couldn't update it.`,
        }
      : {}),
  };
}

/**
 * What an Item's face shows for its Price, or undefined when the Board hides prices or the Item has none.
 * `sources` keeps its identity while the Sources don't change, so a caller's `$derived` doesn't work it out
 * again on every change to the State. Staleness is judged now, when the face is drawn.
 */
export function itemPriceFace(
  item: Item,
  sources: State["sources"],
  showPrices: boolean,
  country?: string,
): PriceFace | undefined {
  return showPrices
    ? priceFace(shownPrice(item, { sources }, Date.now(), country))
    : undefined;
}

/** An amount in whole minor units as the editor's field shows it, in major units: `35.99` for 3599 EUR. */
export function majorAmountText(amount: number, currency: string): string {
  const digits = currencyDigits(currency);
  return (amount / 10 ** digits).toFixed(digits);
}

/**
 * The amount typed in the editor's Price field, in major units (`35.99` or `35,99`), as whole minor units of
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
