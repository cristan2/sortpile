// Reading a page's own description of itself: JSON-LD, Open Graph tags, `<title>` and the rest (SPEC §5.3).
import {
  isHttpProtocol,
  siteOfHost,
  type FetchedPreview,
  type Price,
} from "@sortpile/core";
import { Parser } from "htmlparser2";

/** Longest title kept, in characters. A longer one is cut. */
export const MAX_TITLE_LENGTH = 300;
/** Longest site name kept, in characters. A longer one is cut. */
export const MAX_SITE_LENGTH = 100;
/** Longest release date kept, in characters. A longer one is cut. */
export const MAX_DATE_LENGTH = 40;
/** Longest description kept, in characters. A longer one is cut. */
export const MAX_DESCRIPTION_LENGTH = 1000;
/** Longest image URL kept, in characters. A longer one is left out, since a cut one leads nowhere. */
export const MAX_IMAGE_URL_LENGTH = 2048;
/** Longest JSON-LD type kept, in characters. A longer one is left out: no type of schema.org's is near it. */
export const MAX_PAGE_TYPE_LENGTH = 100;

/** What a page says about itself, before it becomes a Preview. */
export interface PageFacts {
  /** `<meta>` contents by `property` (or `name` when there is no `property`), lower-case. The first of each wins. */
  readonly meta: ReadonlyMap<string, string>;
  /** The text of the document's first `<title>`, outside any `<svg>`. */
  readonly title?: string;
  /** The `href` of the first `<link rel="image_src">`. */
  readonly imageSrc?: string;
  /** The text of each `<script type="application/ld+json">`, in document order, unparsed. */
  readonly jsonLd: readonly string[];
}

/** The error for a page that refused the fetch, or served a bot check with nothing to read (§5.3). */
export const BLOCKED_MESSAGE =
  "This site blocks automatic previews. Set a manual preview or a custom Metadata URL.";

/** The HTTP statuses of a site that refuses automatic fetches. 511 is eMAG's, with its captcha page. */
export const BLOCKING_STATUSES: ReadonlySet<number> = new Set([
  401, 403, 429, 511,
]);

/** Reads `html`, which may be cut off anywhere: `htmlparser2` closes what a cut leaves open. */
export function readPage(html: string): PageFacts {
  const meta = new Map<string, string>();
  const jsonLd: string[] = [];
  let title: string | undefined;
  let imageSrc: string | undefined;
  let titleText: string | undefined; // Set while inside the `<title>` being read.
  let jsonLdText: string | undefined; // Set while inside a JSON-LD `<script>`.
  let svgDepth = 0; // An SVG's own `<title>` is not the document's.
  const parser = new Parser(
    {
      onopentag(name, attributes) {
        if (name === "svg") svgDepth++;
        else if (name === "meta") {
          const key = (attributes["property"] ?? attributes["name"])
            ?.trim()
            .toLowerCase();
          const content = attributes["content"];
          if (key && content !== undefined && !meta.has(key)) {
            meta.set(key, content);
          }
        } else if (name === "title" && svgDepth === 0 && title === undefined) {
          titleText = "";
        } else if (name === "link") {
          const rel = (attributes["rel"] ?? "").toLowerCase().split(/\s+/);
          if (rel.includes("image_src") && imageSrc === undefined) {
            imageSrc = attributes["href"];
          }
        } else if (
          name === "script" &&
          (attributes["type"] ?? "").trim().toLowerCase() ===
            "application/ld+json"
        ) {
          jsonLdText = "";
        }
      },
      ontext(text) {
        if (titleText !== undefined) titleText += text;
        if (jsonLdText !== undefined) jsonLdText += text;
      },
      onclosetag(name) {
        if (name === "svg") svgDepth = Math.max(0, svgDepth - 1);
        else if (name === "title" && titleText !== undefined) {
          title = titleText;
          titleText = undefined;
        } else if (name === "script" && jsonLdText !== undefined) {
          jsonLd.push(jsonLdText);
          jsonLdText = undefined;
        }
      },
    },
    { decodeEntities: true },
  );
  parser.write(html);
  parser.end();
  // A block cut off by the end of the document is kept: it won't parse, and is skipped then.
  if (jsonLdText !== undefined) jsonLd.push(jsonLdText);
  return {
    meta,
    jsonLd,
    ...(title !== undefined && { title }),
    ...(imageSrc !== undefined && { imageSrc }),
  };
}

/** The JSON-LD `@type`s that describe what a page is about, in the sense of §5.5.1. */
const MAIN_TYPES: ReadonlySet<string> = new Set([
  "Product",
  "ProductGroup",
  "IndividualProduct",
  "VideoGame",
  "VideoGameSeries",
  "SoftwareApplication",
  "Movie",
  "Book",
]);

type Json = Record<string, unknown>;

function isJson(value: unknown): value is Json {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** One value or several, as a list. */
function listOf(value: unknown): unknown[] {
  return Array.isArray(value) ? value : value === undefined ? [] : [value];
}

/**
 * Parses a JSON-LD block, replacing raw control characters first: a string may not hold one, and one
 * page does. Whitespace outside strings stays valid. Undefined for a block that still doesn't parse.
 */
function parseJsonLd(block: string): unknown {
  try {
    // eslint-disable-next-line no-control-regex
    return JSON.parse(block.replace(/[\u0000-\u001f]/g, " "));
  } catch {
    return undefined;
  }
}

/** The `@type` names of `entity`, without a schema.org prefix. */
function typesOf(entity: Json): string[] {
  return listOf(entity["@type"])
    .filter((type): type is string => typeof type === "string")
    .map((type) => type.replace(/^https?:\/\/schema\.org\//, ""));
}

/** The first main entity of `blocks`: top-level objects, arrays and `@graph`s alike. */
export function mainEntity(blocks: readonly string[]): Json | undefined {
  const visit = (value: unknown): Json | undefined => {
    for (const entry of listOf(value)) {
      if (!isJson(entry)) continue;
      if (typesOf(entry).some((type) => MAIN_TYPES.has(type))) return entry;
      const inGraph = visit(entry["@graph"]);
      if (inGraph !== undefined) return inGraph;
    }
    return undefined;
  };
  for (const block of blocks) {
    const found = visit(parseJsonLd(block));
    if (found !== undefined) return found;
  }
  return undefined;
}

/** The first string among `value`'s entries, or an `ImageObject`'s or `Thing`'s `url`. */
function stringOf(value: unknown, key = "url"): string | undefined {
  for (const entry of listOf(value)) {
    if (typeof entry === "string") return entry;
    if (isJson(entry) && typeof entry[key] === "string") return entry[key];
  }
  return undefined;
}

/**
 * A number from a JSON number or a string, with a decimal point or comma (`39,99`, `1.234,56`).
 * Undefined when it isn't one.
 */
export function numberOf(value: unknown): number | undefined {
  if (typeof value === "number") {
    return Number.isFinite(value) && value >= 0 ? value : undefined;
  }
  if (typeof value !== "string") return undefined;
  let digits = value.replace(/\s/g, "");
  const comma = digits.lastIndexOf(",");
  const point = digits.lastIndexOf(".");
  if (comma > point) {
    // The comma is the decimal when the point (if any) came before it, as in 1.234,56; or when it
    // is the only separator and has one or two digits after it.
    const decimal = point >= 0 || /^[^,]*,\d{1,2}$/.test(digits);
    digits = decimal
      ? digits.replace(/\./g, "").replace(",", ".")
      : digits.replace(/,/g, "");
  } else {
    digits = digits.replace(/,/g, "");
  }
  if (!/^\d+(\.\d+)?$|^\.\d+$/.test(digits)) return undefined;
  return Number(digits);
}

/** The number of digits after the decimal point that `currency` uses, such as 2 for EUR and 0 for JPY. */
function minorDigits(currency: string): number | undefined {
  try {
    return new Intl.NumberFormat("en", {
      style: "currency",
      currency,
    }).resolvedOptions().maximumFractionDigits;
  } catch {
    return undefined;
  }
}

/**
 * The Price an entity's `offers` ask: the `Offer`'s price, or the first of several, or an
 * `AggregateOffer`'s `lowPrice`. The original comes from a `priceSpecification` of `StrikethroughPrice`.
 * Undefined when the currency is missing or the amount isn't a number.
 */
export function priceOf(entity: Json, fetchedAt: number): Price | undefined {
  const offer = listOf(entity["offers"]).find(isJson);
  if (offer === undefined) return undefined;
  const specifications = listOf(offer["priceSpecification"]).filter(isJson);
  const isStrikethrough = (spec: Json) =>
    typeof spec["priceType"] === "string" &&
    spec["priceType"].endsWith("StrikethroughPrice");
  const current = specifications.find((spec) => !isStrikethrough(spec));
  const amount = numberOf(
    offer["price"] ?? offer["lowPrice"] ?? current?.["price"],
  );
  const rawCurrency = offer["priceCurrency"] ?? current?.["priceCurrency"];
  if (amount === undefined || typeof rawCurrency !== "string") return undefined;
  const currency = rawCurrency.trim().toUpperCase();
  const digits = /^[A-Z]{3}$/.test(currency)
    ? minorDigits(currency)
    : undefined;
  if (digits === undefined) return undefined;
  const minor = (value: number) => Math.round(value * 10 ** digits);
  const original = numberOf(specifications.find(isStrikethrough)?.["price"]);
  return {
    amount: minor(amount),
    currency,
    ...(original !== undefined && { originalAmount: minor(original) }),
    fetchedAt,
  };
}

/**
 * The main entity's `sku` when it is a product id of digits only, as a GOG game page's is (`"2093619782"`,
 * measurements/G1.md §3). Undefined for any other page, or when the page has none.
 */
export function skuOf(facts: PageFacts): string | undefined {
  const sku = mainEntity(facts.jsonLd)?.["sku"];
  const id = typeof sku === "number" ? String(sku) : sku;
  return typeof id === "string" && /^\d+$/.test(id.trim())
    ? id.trim()
    : undefined;
}

/** `ratingValue` out of `bestRating` (5 unless given) as 0 to 100. */
function ratingOf(entity: Json): number | undefined {
  const aggregate = listOf(entity["aggregateRating"]).find(isJson);
  if (aggregate === undefined) return undefined;
  const value = numberOf(aggregate["ratingValue"]);
  const best = numberOf(aggregate["bestRating"] ?? 5);
  if (value === undefined || best === undefined || best === 0) return undefined;
  return Math.min(100, Math.round((value / best) * 100));
}

/**
 * The Preview of the page at `pageUrl`, the URL that answered after redirects, with the page's JSON-LD
 * type. Each field comes from the first source that has it: the page's main JSON-LD entity, Open Graph,
 * `twitter:` tags, `<meta name="description">`, `<link rel="image_src">`, `<title>`. The site falls back
 * to the host without `www.`. Throws when the page has no title: the blocked-fetch error when it has
 * nothing else either, as a bot check has.
 */
export function previewOf(
  facts: PageFacts,
  pageUrl: URL,
  fetchedAt: number,
): FetchedPreview {
  const { meta } = facts;
  const entity = mainEntity(facts.jsonLd);
  const title =
    text(stringOf(entity?.["name"], "name"), MAX_TITLE_LENGTH) ||
    text(meta.get("og:title"), MAX_TITLE_LENGTH) ||
    text(meta.get("twitter:title"), MAX_TITLE_LENGTH) ||
    text(facts.title, MAX_TITLE_LENGTH);
  if (title === "") {
    throw new Error(
      meta.size === 0 && facts.jsonLd.length === 0
        ? BLOCKED_MESSAGE
        : "The page has no title",
    );
  }
  const site =
    text(meta.get("og:site_name"), MAX_SITE_LENGTH) ||
    siteOfHost(pageUrl.hostname);
  const imageUrl =
    imageUrlOf(stringOf(entity?.["image"]), pageUrl) ??
    imageUrlOf(meta.get("og:image"), pageUrl) ??
    imageUrlOf(meta.get("twitter:image"), pageUrl) ??
    imageUrlOf(facts.imageSrc, pageUrl);
  const description =
    text(
      stringOf(entity?.["description"], "description"),
      MAX_DESCRIPTION_LENGTH,
    ) ||
    text(meta.get("og:description"), MAX_DESCRIPTION_LENGTH) ||
    text(meta.get("twitter:description"), MAX_DESCRIPTION_LENGTH) ||
    text(meta.get("description"), MAX_DESCRIPTION_LENGTH);
  const rating = entity === undefined ? undefined : ratingOf(entity);
  const releaseDate = text(
    stringOf(entity?.["datePublished"], "") ??
      stringOf(entity?.["releaseDate"], ""),
    MAX_DATE_LENGTH,
  );
  const price = entity === undefined ? undefined : priceOf(entity, fetchedAt);
  const pageType = entity === undefined ? undefined : typesOf(entity)[0];
  return {
    title,
    site,
    ...(imageUrl !== undefined && { imageUrl }),
    ...(rating !== undefined && { rating }),
    ...(releaseDate !== "" && { releaseDate }),
    ...(description !== "" && { description }),
    ...(price !== undefined && { price }),
    ...(pageType !== undefined &&
      pageType.length <= MAX_PAGE_TYPE_LENGTH && { pageType }),
    fetchedAt,
  };
}

/** Whitespace collapsed and trimmed, cut to `maxLength`. "" for none. */
function text(value: string | undefined, maxLength: number): string {
  return (value ?? "").replace(/\s+/g, " ").trim().slice(0, maxLength).trim();
}

/** `value` resolved against the page, when that gives an http or https URL of a length to keep. */
function imageUrlOf(
  value: string | undefined,
  pageUrl: URL,
): string | undefined {
  const trimmed = value?.trim();
  if (!trimmed) return undefined;
  try {
    const url = new URL(trimmed, pageUrl);
    return isHttpProtocol(url.protocol) &&
      url.href.length <= MAX_IMAGE_URL_LENGTH
      ? url.href
      : undefined;
  } catch {
    return undefined;
  }
}

/** What the Inspector records of a page (§16.2.3): its `<head>`-like parts, never its body. */
export interface PageMetadata {
  /** Every `<meta>` tag's attributes, in document order. */
  readonly meta: readonly Readonly<Record<string, string>>[];
  /** The text of the document's first `<title>`, outside any `<svg>`. */
  readonly title?: string;
  /** The `href` of the first `<link rel="canonical">`. */
  readonly canonical?: string;
  /** The text of each `<script type="application/ld+json">`, in document order, unparsed. */
  readonly jsonLd: readonly string[];
}

/**
 * Reads `html` for the Inspector: unlike `readPage`, every `<meta>` tag with all its attributes, and the
 * canonical link. Only an inspection calls it, so previews never pay for it.
 */
export function readPageMetadata(html: string): PageMetadata {
  const meta: Record<string, string>[] = [];
  const jsonLd: string[] = [];
  let title: string | undefined;
  let canonical: string | undefined;
  let titleText: string | undefined;
  let jsonLdText: string | undefined;
  let svgDepth = 0;
  const parser = new Parser(
    {
      onopentag(name, attributes) {
        if (name === "svg") svgDepth++;
        else if (name === "meta") meta.push({ ...attributes });
        else if (name === "title" && svgDepth === 0 && title === undefined) {
          titleText = "";
        } else if (name === "link" && canonical === undefined) {
          const rel = (attributes["rel"] ?? "").toLowerCase().split(/\s+/);
          if (rel.includes("canonical")) canonical = attributes["href"];
        } else if (
          name === "script" &&
          (attributes["type"] ?? "").trim().toLowerCase() ===
            "application/ld+json"
        ) {
          jsonLdText = "";
        }
      },
      ontext(text) {
        if (titleText !== undefined) titleText += text;
        if (jsonLdText !== undefined) jsonLdText += text;
      },
      onclosetag(name) {
        if (name === "svg") svgDepth = Math.max(0, svgDepth - 1);
        else if (name === "title" && titleText !== undefined) {
          title = titleText;
          titleText = undefined;
        } else if (name === "script" && jsonLdText !== undefined) {
          jsonLd.push(jsonLdText);
          jsonLdText = undefined;
        }
      },
    },
    { decodeEntities: true },
  );
  parser.write(html);
  parser.end();
  if (jsonLdText !== undefined) jsonLd.push(jsonLdText);
  if (title === undefined && titleText !== undefined) title = titleText;
  return {
    meta,
    jsonLd,
    ...(title !== undefined && { title: title.trim() }),
    ...(canonical !== undefined && { canonical }),
  };
}
