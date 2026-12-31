// The page as the user changed it in the save panel (SPEC §19.5, §18.4).
import {
  isKnownCurrency,
  DEFAULT_PREFERRED_CURRENCIES,
  majorAmountText,
  mergeTags,
  parseMinorAmount,
  typeOfPage,
  typeOfUrl,
  type HandedPage,
  type ItemType,
  type PageDestination,
} from "@sortpile/core";

/** What the panel's fields hold. */
export interface PageFields {
  readonly title: string;
  /** Undefined for "No image". */
  readonly imageUrl: string | undefined;
  readonly note: string;
  /** "" for none. */
  readonly type: ItemType | "";
  readonly userTags: readonly string[];
  /** In major units, as typed. "" for none. */
  readonly amount: string;
  readonly currency: string;
}

/** The fields as the page fills them in. */
export function fieldsOf(page: HandedPage): PageFields {
  const { preview, pageType, note = "" } = page;
  const price = preview?.price;
  const isFillable = price !== undefined && isKnownCurrency(price.currency);
  return {
    title: preview?.title ?? "",
    imageUrl: preview?.imageUrl,
    note,
    type:
      typeOfUrl(page.targetUrl) ??
      (pageType === undefined ? undefined : typeOfPage(pageType, {})) ??
      "",
    userTags: [],
    amount: isFillable ? majorAmountText(price.amount, price.currency) : "",
    currency: isFillable ? price.currency : DEFAULT_PREFERRED_CURRENCIES[0]!,
  };
}

/**
 * The page to hand over: only what the user changed counts as typed by them. What they took away, such as the
 * image, is left out of what the page gave. A blank title and a Price that can't be read change nothing.
 */
export function editedPage(
  page: HandedPage,
  fields: PageFields,
  destination: PageDestination | undefined,
): HandedPage {
  const given = fieldsOf(page);
  const title = fields.title.replaceAll(/\s+/g, " ").trim();
  const isTitleTyped = title !== "" && title !== given.title.trim();
  const isImagePicked =
    fields.imageUrl !== undefined && fields.imageUrl !== given.imageUrl;
  const isPriceTyped =
    fields.amount.trim() !== given.amount ||
    (given.amount !== "" && fields.currency !== given.currency);
  const amount = parseMinorAmount(fields.amount, fields.currency);
  const userTags = mergeTags(fields.userTags);
  const note = fields.note.trim();

  const { id, targetUrl, pile, pageType } = page;
  const preview = page.preview && { ...page.preview };
  if (fields.imageUrl === undefined) delete preview?.imageUrl;
  if (isPriceTyped && fields.amount.trim() === "") delete preview?.price;
  return {
    id,
    targetUrl,
    pile,
    ...(preview !== undefined && { preview }),
    // "None" for a Type that the page gave: without its type, none comes back.
    ...(pageType !== undefined &&
      (fields.type !== "" || given.type === "") && { pageType }),
    ...(destination !== undefined && { destination }),
    ...(fields.type !== "" &&
      fields.type !== given.type && { type: fields.type }),
    ...((isTitleTyped || isImagePicked) && {
      manualPreview: {
        title: isTitleTyped ? title : "",
        ...(isImagePicked && { imageUrl: fields.imageUrl }),
      },
    }),
    ...(isPriceTyped &&
      amount !== undefined && {
        manualPrice: { amount, currency: fields.currency },
      }),
    ...(userTags.length > 0 && { userTags }),
    ...(note !== "" && { note }),
  };
}
