// Reading a page's own description of itself: Open Graph tags and `<title>` (SPEC §5.3).
import { isHttpProtocol, siteOfHost, type Preview } from "@sortpile/core";
import { Parser } from "htmlparser2";

/** Longest title kept, in characters. A longer one is cut. */
export const MAX_TITLE_LENGTH = 300;
/** Longest site name kept, in characters. A longer one is cut. */
export const MAX_SITE_LENGTH = 100;
/** Longest description kept, in characters. A longer one is cut. */
export const MAX_DESCRIPTION_LENGTH = 1000;

/** What a page says about itself, before it becomes a Preview. */
export interface PageFacts {
  /** `<meta>` contents by `property` (or `name` when there is no `property`), lower-case. The first of each wins. */
  readonly meta: ReadonlyMap<string, string>;
  /** The text of the document's first `<title>`, outside any `<svg>`. */
  readonly title?: string;
  // Milestone I adds the JSON-LD blocks (`<script type="application/ld+json">`) here, collected by
  // the same parser handlers.
}

/** Reads `html`, which may be cut off anywhere: `htmlparser2` closes what a cut leaves open. */
export function readPage(html: string): PageFacts {
  const meta = new Map<string, string>();
  let title: string | undefined;
  let titleText: string | undefined; // Set while inside the `<title>` being read.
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
        }
      },
      ontext(text) {
        if (titleText !== undefined) titleText += text;
      },
      onclosetag(name) {
        if (name === "svg") svgDepth = Math.max(0, svgDepth - 1);
        else if (name === "title" && titleText !== undefined) {
          title = titleText;
          titleText = undefined;
        }
      },
    },
    { decodeEntities: true },
  );
  parser.write(html);
  parser.end();
  return title === undefined ? { meta } : { meta, title };
}

/**
 * The Preview of the page at `pageUrl`, the URL that answered after redirects: Open Graph first, then
 * `<title>`. The site falls back to the host without `www.`. Throws when the page has no title.
 */
export function previewOf(
  facts: PageFacts,
  pageUrl: URL,
  fetchedAt: number,
): Preview {
  const { meta } = facts;
  const title =
    text(meta.get("og:title"), MAX_TITLE_LENGTH) ||
    text(facts.title, MAX_TITLE_LENGTH);
  if (title === "") throw new Error("The page has no title");
  const site =
    text(meta.get("og:site_name"), MAX_SITE_LENGTH) ||
    siteOfHost(pageUrl.hostname);
  const imageUrl = absoluteUrl(meta.get("og:image"), pageUrl);
  const description = text(meta.get("og:description"), MAX_DESCRIPTION_LENGTH);
  return {
    title,
    site,
    ...(imageUrl !== undefined && { imageUrl }),
    ...(description !== "" && { description }),
    fetchedAt,
  };
}

/** Whitespace collapsed and trimmed, cut to `maxLength`. "" for none. */
function text(value: string | undefined, maxLength: number): string {
  return (value ?? "").replace(/\s+/g, " ").trim().slice(0, maxLength).trim();
}

/** `value` resolved against the page, when that gives an http or https URL. */
function absoluteUrl(
  value: string | undefined,
  pageUrl: URL,
): string | undefined {
  const trimmed = value?.trim();
  if (!trimmed) return undefined;
  try {
    const url = new URL(trimmed, pageUrl);
    return isHttpProtocol(url.protocol) ? url.href : undefined;
  } catch {
    return undefined;
  }
}
