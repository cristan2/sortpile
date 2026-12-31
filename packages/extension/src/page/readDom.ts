// Reads the page the user clicked on, by ADR 0009's limits (SPEC §19.2).

/** What a page gives. It has only what can be sent out of the page as it is, so no `Map`. */
export interface ReadPage {
  /** The address the page had when it was read. */
  readonly url: string;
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

export interface ReadLimits {
  /** Which images are large enough to offer, and how many of them (§19.2.3). */
  readonly minImageSize: number;
  readonly maxImages: number;
  /** How long to wait for a page that is still arriving, before reading what is there. */
  readonly loadWaitMs: number;
}

/**
 * Reads the open page. It runs inside that page, where the browser takes only this function's own text: it must
 * not use anything from outside itself but its argument and the page. It reads what the server reads of a page
 * (`readPage` in the server's `generic/page.ts`), which its test compares.
 *
 * Some sites change the address without loading a new page, and may leave the old page's description behind.
 * When the description names the address the page was loaded at and that isn't the one it has now, only the title
 * is read.
 */
export async function readDom(limits: ReadLimits): Promise<ReadPage> {
  if (document.readyState === "loading")
    await new Promise((resolve) => {
      document.addEventListener("DOMContentLoaded", resolve, { once: true });
      setTimeout(resolve, limits.loadWaitMs);
    });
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
    if (images.size >= limits.maxImages) break;
    const url = image.currentSrc || image.src;
    if (
      /^https?:/i.test(url) &&
      image.naturalWidth >= limits.minImageSize &&
      image.naturalHeight >= limits.minImageSize
    )
      images.add(url);
  }
  const pathOf = (url: string | null | undefined) => {
    try {
      return url ? new URL(url, location.href).pathname : undefined;
    } catch {
      return undefined;
    }
  };
  const loadedAt = pathOf(performance.getEntriesByType("navigation")[0]?.name);
  const described = pathOf(
    document.querySelector("link[rel=canonical]")?.getAttribute("href") ??
      meta.get("og:url"),
  );
  const isLeftBehind =
    described !== undefined &&
    described === loadedAt &&
    described !== location.pathname;
  return {
    url: location.href,
    meta: isLeftBehind ? [] : [...meta],
    title: document.title,
    ...(imageSrc !== undefined && !isLeftBehind && { imageSrc }),
    jsonLd: isLeftBehind ? [] : jsonLd,
    selection: String(getSelection() ?? ""),
    images: [...images],
  };
}
