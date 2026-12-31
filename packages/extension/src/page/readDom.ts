// Reads the page the user clicked on, by ADR 0009's limits (SPEC §19.2).

/** What a page gives. It has only what can be sent out of the page as it is, so no `Map`. */
export interface ReadPage {
  /** `<meta>` contents by lower-case `property` (or `name`), the first of each. */
  readonly meta: readonly (readonly [string, string])[];
  /** "" for none. */
  readonly title: string;
  readonly imageSrc?: string;
  /** The text of each JSON-LD block, unparsed. */
  readonly jsonLd: readonly string[];
  /** The text the user selected. "" for none. */
  readonly selection: string;
  /** The addresses of the page's large images, in its order. */
  readonly images: readonly string[];
}

/** Which images are large enough to offer, and how many of them (§19.2.3). */
export interface ImageLimits {
  readonly minSize: number;
  readonly maxCount: number;
}

/**
 * Reads the open page. It runs inside that page, where the browser takes only this function's own text: it must
 * not use anything from outside itself but its argument and the page. It reads what the server reads of a page
 * (`readPage` in the server's `generic/page.ts`), which its test compares.
 */
export function readDom(limits: ImageLimits): ReadPage {
  const meta = new Map<string, string>();
  for (const tag of document.querySelectorAll("meta[content]")) {
    const key = (tag.getAttribute("property") ?? tag.getAttribute("name"))
      ?.trim()
      .toLowerCase();
    if (key && !meta.has(key)) meta.set(key, tag.getAttribute("content") ?? "");
  }
  const jsonLd: string[] = [];
  for (const script of document.querySelectorAll("script[type]")) {
    const type = script.getAttribute("type")?.trim().toLowerCase();
    if (type === "application/ld+json") jsonLd.push(script.textContent ?? "");
  }
  let imageSrc: string | undefined;
  for (const link of document.querySelectorAll("link[rel][href]")) {
    const rel = (link.getAttribute("rel") ?? "").toLowerCase().split(/\s+/);
    if (rel.includes("image_src"))
      imageSrc ??= link.getAttribute("href") ?? undefined;
  }
  const images = new Set<string>();
  for (const image of document.querySelectorAll("img")) {
    if (images.size >= limits.maxCount) break;
    const url = image.currentSrc || image.src;
    if (
      /^https?:/i.test(url) &&
      image.naturalWidth >= limits.minSize &&
      image.naturalHeight >= limits.minSize
    )
      images.add(url);
  }
  return {
    meta: [...meta],
    title: document.title,
    ...(imageSrc !== undefined && { imageSrc }),
    jsonLd,
    selection: String(getSelection() ?? ""),
    images: [...images],
  };
}
