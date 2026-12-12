import {
  currencyDigits,
  discountPercent,
  formatPrice,
  type Price,
  type ShownPrice,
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
          stale: `Price from ${dateOf(price.fetchedAt, locale)}. Couldn't update it.`,
        }
      : {}),
  };
}

/** An amount in whole minor units as the editor's field shows it, in major units: `35.99` for 3599 EUR. */
export function majorAmountText(amount: number, currency: string): string {
  const digits = currencyDigits(currency);
  return (amount / 10 ** digits).toFixed(digits);
}

/**
 * The amount typed in the editor's Price field, in major units, as a number: `35.99` or `35,99`. Undefined
 * for anything else, a negative amount included.
 */
export function parseMajorAmount(text: string): number | undefined {
  const normalized = text.trim().replace(",", ".");
  if (!/^\d+(\.\d+)?$/.test(normalized)) return undefined;
  return Number(normalized);
}
