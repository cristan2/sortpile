// Reading a fetched page's HTML for its own description of itself (SPEC §5.3). What the description gives
// is worked out in core, for the browser extension to use too (§19.2).
import {
  previewOfPage,
  type FetchedPreview,
  type PageFacts,
} from "@sortpile/core";
import { Parser } from "htmlparser2";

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

/**
 * The Preview of the page at `pageUrl`, the URL that answered after redirects. Throws when the page has
 * no title: the blocked-fetch error when it has nothing else either, as a bot check has.
 */
export function previewOf(
  facts: PageFacts,
  pageUrl: URL,
  fetchedAt: number,
): FetchedPreview {
  const preview = previewOfPage(facts, pageUrl, fetchedAt);
  if (preview !== undefined) return preview;
  throw new Error(
    facts.meta.size === 0 && facts.jsonLd.length === 0
      ? BLOCKED_MESSAGE
      : "The page has no title",
  );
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
