// The GOG library and wishlist Sources (SPEC §6, §12.2): a public profile's games, read from the JSON
// GOG's own profile pages call. The endpoints' facts are in docs/measurements/G1.md §1 and §2. The answers
// are user data, so nothing here is cached (ADR 0002), and the profile's user ids are never kept or logged.
import {
  GOG_PRODUCT_ID,
  gogUserOf,
  type GogGame,
  type GogLibraryResponse,
  type GogWishlistResponse,
} from "@sortpile/core";
import { USER_AGENT } from "../net/safe-fetch.ts";
import { currentRecorder } from "../inspect/recorder.ts";
import { recordingSourceFetch } from "../inspect/source-fetch.ts";
import { SourceError, STATUS } from "./errors.ts";

/** How long one GOG page may take to answer *(default)*. */
export const GOG_TIMEOUT_MS = 10_000;

/**
 * The most of one answer read, in bytes *(default)*. The wishlist's HTML page is about 740 kB, with its
 * `gogData` about 450 kB in (G1 §2); a JSON page is far smaller.
 */
export const MAX_GOG_PAGE_BYTES = 2 * 1024 * 1024;

/**
 * The most pages read of one library or wishlist *(default)*: 50 games a library page, 100 a wishlist
 * page (G1). A profile claiming more is read up to here.
 */
export const MAX_GOG_PAGES = 100;

const GOG_ORIGIN = "https://www.gog.com";

/** The status of a page that was read. */
const HTTP_OK = 200;

/** The statuses a profile its owner keeps private might answer with (G1 could try none). */
const REFUSED: ReadonlySet<number> = new Set([401, 403]);

/** A store path, `/en/game/<slug>` with any language segment (G1 §1: always `/en/` so far). */
const STORE_PATH = /^\/(?:[a-z]{2}(?:-[a-z]{2})?\/)?game\/([a-z0-9_-]+)\/?$/i;

/** A slug as the wishlist gives it: G1 saw only `[a-z0-9_]`, and a `-` is let through rather than drop the game. */
const SLUG = /^[a-z0-9_-]+$/i;

/**
 * Where `gogData` starts in the wishlist page: the one JSON assignment read from it (the owner's ADR 0004
 * decision, G5's Notes). Nothing else of the page is read.
 */
const GOG_DATA = /\bvar\s+gogData\s*=\s*/;

export interface GogSources {
  library(user: string): Promise<GogLibraryResponse>;
  wishlist(user: string): Promise<GogWishlistResponse>;
}

export interface GogSourcesOptions {
  /** Replaceable in tests, which replay recorded answers. */
  readonly fetch?: typeof fetch;
}

/** The profile name of a profile text, or a 400 before any request. */
export function requireUser(text: string): string {
  if (text.trim() === "")
    throw new SourceError(
      "Enter a GOG profile: its name or its gog.com/u/ URL.",
      STATUS.badRequest,
    );
  const user = gogUserOf(text);
  if (user === undefined)
    throw new SourceError(
      `"${text.trim().slice(0, 100)}" isn't a GOG profile name or a gog.com/u/ URL.`,
      STATUS.badRequest,
    );
  return user;
}

export function createGogSources(options: GogSourcesOptions = {}): GogSources {
  const fetchFn = recordingSourceFetch(options.fetch ?? fetch);

  /** A GET to GOG, its body read as text. A 404 is the profile's: `missing` says so. */
  async function get(url: string, missing: string): Promise<string> {
    let response: Response;
    try {
      response = await fetchFn(url, {
        headers: { "user-agent": USER_AGENT },
        signal: AbortSignal.timeout(GOG_TIMEOUT_MS),
      });
    } catch {
      throw new SourceError(
        "GOG didn't answer. Try again later.",
        STATUS.badGateway,
      );
    }
    if (response.status === STATUS.notFound) {
      await response.body?.cancel().catch(() => undefined);
      throw new SourceError(missing, STATUS.notFound);
    }
    if (REFUSED.has(response.status)) {
      await response.body?.cancel().catch(() => undefined);
      throw new SourceError(
        "GOG refused to show this profile: it is private. " +
          "To share it, make the profile public in GOG's privacy settings.",
        STATUS.notFound,
      );
    }
    if (!response.ok) {
      await response.body?.cancel().catch(() => undefined);
      throw new SourceError(
        `GOG answered HTTP ${response.status}. Try again later.`,
        STATUS.badGateway,
      );
    }
    return readText(response);
  }

  async function getJson(url: string, missing: string): Promise<unknown> {
    const text = await get(url, missing);
    try {
      return JSON.parse(text) as unknown;
    } catch {
      throw unexpected();
    }
  }

  return {
    async library(text) {
      const user = requireUser(text);
      const missing = `GOG has no public profile called "${user}". Check the name, and that the profile is public in GOG's privacy settings.`;
      const items: GogGame[] = [];
      const seen = new Set<string>();
      let pages = 1;
      for (let page = 1; page <= pages; page++) {
        const body = await getJson(
          `${GOG_ORIGIN}/u/${encodeURIComponent(user)}/games/stats?page=${page}`,
          missing,
        );
        const answer = libraryPage(body);
        if (answer === undefined) throw unexpected();
        if (page === 1) pages = Math.min(answer.pages, MAX_GOG_PAGES);
        for (const game of answer.games) {
          // No game came twice (G1 §1); should GOG's sort shift between pages, one copy is kept.
          if (seen.has(game.productId)) continue;
          seen.add(game.productId);
          items.push(game);
        }
      }
      if (items.length === 0)
        throw new SourceError(
          "GOG shows no games in this library: the profile's games are private, or it has none. " +
            "To share them, make the profile public in GOG's privacy settings.",
          STATUS.notFound,
        );
      return { items };
    },

    async wishlist(text) {
      const user = requireUser(text);
      const missing = `GOG has no public wishlist for "${user}". Check the name, and that the wishlist is public in GOG's privacy settings.`;
      const pageUrl = `${GOG_ORIGIN}/u/${encodeURIComponent(user)}/wishlist`;
      const html = await get(pageUrl, missing);
      const data = gogDataOf(html);
      // For an inspection, the page's one JSON assignment is its raw answer (§16.2.3): the body isn't kept.
      if (data !== undefined)
        currentRecorder()?.json(pageUrl, HTTP_OK, JSON.stringify(data));
      const first = data === undefined ? undefined : wishlistPage(data);
      const userId = data === undefined ? undefined : wishlistUserId(data);
      if (first === undefined || userId === undefined) throw unexpected();
      const items: GogGame[] = [...first.games];
      const pages = Math.min(first.totalPages, MAX_GOG_PAGES);
      try {
        for (let page = 2; page <= pages; page++) {
          const body = await getJson(
            `${GOG_ORIGIN}/public_wishlist/${userId}/search?mediaType=0&page=${page}&sortBy=date_added`,
            missing,
          );
          const answer = wishlistPage(body);
          if (answer === undefined) throw unexpected();
          items.push(...answer.games);
        }
      } catch (error) {
        // The later pages failed: page 1 still comes, and the web app says how many GOG holds (§6).
        if (!(error instanceof SourceError)) throw error;
        if (items.length === 0) throw error;
        return { items: distinct(items), total: first.totalProducts };
      }
      if (items.length === 0)
        throw new SourceError(
          "GOG shows no games on this wishlist: it is private or empty. " +
            "To share it, make the wishlist public in GOG's privacy settings.",
          STATUS.notFound,
        );
      // A wishlist longer than `MAX_GOG_PAGES` pages: what came is partial, said as when a page fails (§6).
      return first.totalPages > pages
        ? { items: distinct(items), total: first.totalProducts }
        : { items: distinct(items) };
    },
  };
}

/** The failure for an answer that isn't the measured shape (§6): never silent. */
function unexpected(): SourceError {
  return new SourceError(
    "GOG's answer wasn't what sortpile expects: GOG may have changed it. Try again later.",
    STATUS.badGateway,
  );
}

/** The games without a repeated product id, the first copy kept. */
function distinct(games: readonly GogGame[]): GogGame[] {
  const seen = new Set<string>();
  return games.filter((game) => {
    if (seen.has(game.productId)) return false;
    seen.add(game.productId);
    return true;
  });
}

/** The body as text, at most `MAX_GOG_PAGE_BYTES` of it. */
async function readText(response: Response): Promise<string> {
  const reader = response.body?.getReader();
  if (reader === undefined) return "";
  const decoder = new TextDecoder();
  let text = "";
  let bytes = 0;
  let complete = false;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) {
        complete = true;
        break;
      }
      bytes += value.byteLength;
      if (bytes > MAX_GOG_PAGE_BYTES)
        throw new SourceError(
          "GOG's answer was too large. Try again later.",
          STATUS.badGateway,
        );
      text += decoder.decode(value, { stream: true });
    }
  } catch (error) {
    if (error instanceof SourceError) throw error;
    throw new SourceError(
      "GOG's answer broke off. Try again later.",
      STATUS.badGateway,
    );
  } finally {
    // An answer left unread (too large, broken off) is cancelled, so its download stops too.
    if (!complete) await reader.cancel().catch(() => undefined);
    reader.releaseLock();
  }
  return text + decoder.decode();
}

type Json = Record<string, unknown>;

function isObject(value: unknown): value is Json {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** A whole number of at least `min`, or undefined. */
function wholeOf(value: unknown, min: number): number | undefined {
  return typeof value === "number" &&
    Number.isSafeInteger(value) &&
    value >= min
    ? value
    : undefined;
}

/** A product id, given as digits or a number, as a string; or undefined. */
function productIdOf(value: unknown): string | undefined {
  const id =
    typeof value === "number" && Number.isSafeInteger(value)
      ? String(value)
      : value;
  return typeof id === "string" && GOG_PRODUCT_ID.test(id) ? id : undefined;
}

/** A trimmed, non-empty title, or undefined. */
function titleOf(value: unknown): string | undefined {
  const title =
    typeof value === "string" ? value.replace(/\s+/g, " ").trim() : "";
  return title === "" ? undefined : title;
}

/** An image URL as GOG gives it, made `https` (it may start with `//`), or undefined. */
function imageOf(value: unknown): string | undefined {
  if (typeof value !== "string" || value.trim() === "") return undefined;
  try {
    const url = new URL(value.trim(), GOG_ORIGIN);
    if (url.protocol !== "https:" && url.protocol !== "http:") return undefined;
    url.protocol = "https:";
    return url.href;
  } catch {
    return undefined;
  }
}

/**
 * One page of `games/stats`: its `pages` and its games, or undefined when it isn't the measured shape.
 * A row without a usable id, store path or title is skipped. Its `stats`, keyed by the user's Galaxy id,
 * are never read.
 */
export function libraryPage(
  body: unknown,
): { pages: number; games: GogGame[] } | undefined {
  if (!isObject(body)) return undefined;
  const pages = wholeOf(body["pages"], 1);
  const embedded = body["_embedded"];
  const rows = isObject(embedded) ? embedded["items"] : undefined;
  if (pages === undefined || !Array.isArray(rows)) return undefined;
  const games = rows.flatMap((row): GogGame[] => {
    const game = isObject(row) ? row["game"] : undefined;
    if (!isObject(game)) return [];
    const productId = productIdOf(game["id"]);
    const path = typeof game["url"] === "string" ? game["url"] : "";
    const slug = STORE_PATH.exec(path)?.[1]?.toLowerCase();
    const title = titleOf(game["title"]);
    const imageUrl = imageOf(game["image"]);
    if (productId === undefined || slug === undefined || title === undefined)
      return [];
    return [{ productId, slug, title, ...(imageUrl && { imageUrl }) }];
  });
  // Rows, but none usable: GOG's answer changed, not the profile.
  if (rows.length > 0 && games.length === 0) return undefined;
  return { pages, games };
}

/**
 * One wishlist page, from `gogData` or from `public_wishlist/<id>/search`: its `totalPages`,
 * `totalProducts` and games, or undefined when it isn't the measured shape.
 */
export function wishlistPage(
  body: unknown,
): { totalPages: number; totalProducts: number; games: GogGame[] } | undefined {
  if (!isObject(body)) return undefined;
  const totalPages = wholeOf(body["totalPages"], 0);
  const totalProducts = wholeOf(body["totalProducts"], 0);
  const rows = body["products"];
  if (
    totalPages === undefined ||
    totalProducts === undefined ||
    !Array.isArray(rows)
  )
    return undefined;
  const games = rows.flatMap((row): GogGame[] => {
    if (!isObject(row)) return [];
    const productId = productIdOf(row["id"]);
    const slug = typeof row["slug"] === "string" ? row["slug"] : "";
    const title = titleOf(row["title"]);
    const imageUrl = imageOf(row["image"]);
    if (productId === undefined || !SLUG.test(slug) || title === undefined)
      return [];
    return [
      {
        productId,
        slug: slug.toLowerCase(),
        title,
        ...(imageUrl && { imageUrl }),
      },
    ];
  });
  if (rows.length > 0 && games.length === 0) return undefined;
  return { totalPages, totalProducts, games };
}

/** A user id as a string: G1 recorded a number, and GOG served a string of digits by 2026-12. */
const USER_ID = /^[1-9][0-9]*$/;

/**
 * `gogData.userInfo.id`, the numeric id `public_wishlist/` needs, as digits; or undefined. Never kept.
 * GOG gives it as a number or as a string of digits; a string is taken as is, so an id past
 * `Number.MAX_SAFE_INTEGER` keeps its digits.
 */
function wishlistUserId(data: unknown): string | undefined {
  const info = isObject(data) ? data["userInfo"] : undefined;
  const raw = isObject(info) ? info["id"] : undefined;
  if (typeof raw === "string") return USER_ID.test(raw) ? raw : undefined;
  const id = wholeOf(raw, 1);
  return id === undefined ? undefined : String(id);
}

/**
 * The value of the page's `var gogData = {…};`, parsed, or undefined. Only that one JSON assignment is
 * read: the object is cut at its closing brace by counting braces outside strings, then parsed as JSON.
 */
export function gogDataOf(html: string): unknown {
  const match = GOG_DATA.exec(html);
  if (match === null) return undefined;
  const start = match.index + match[0].length;
  if (html[start] !== "{") return undefined;
  let depth = 0;
  let inString = false;
  for (let i = start; i < html.length; i++) {
    const char = html[i];
    if (inString) {
      if (char === "\\") i++;
      else if (char === '"') inString = false;
      continue;
    }
    if (char === '"') inString = true;
    else if (char === "{") depth++;
    else if (char === "}" && --depth === 0) {
      try {
        return JSON.parse(html.slice(start, i + 1)) as unknown;
      } catch {
        return undefined;
      }
    }
  }
  return undefined;
}
