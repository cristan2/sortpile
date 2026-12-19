// The shapes of the GOG Source endpoints (SPEC §6, §12.2), shared by the web app and the server.

export const GOG_LIBRARY_PATH = "/api/gog/library";
export const GOG_WISHLIST_PATH = "/api/gog/wishlist";

/**
 * A GOG profile name, as `gog.com/u/<name>` holds it: letters, digits, `_`, `-` and `.`. Checked
 * before any request.
 */
export const GOG_USERNAME = /^[A-Za-z0-9_.-]{1,64}$/;

/** One game of a GOG library or wishlist (measurements/G1.md §1, §2). */
export interface GogGame {
  /** GOG's product id: digits, as a string (`"1"` for Fallout Classic). */
  readonly productId: string;
  /** The slug of its store path, `/en/game/<slug>`: for a game sold inside a pack, the pack's. */
  readonly slug: string;
  readonly title: string;
  /** Its cover, an `https` URL. Missing when GOG gave none. */
  readonly imageUrl?: string;
}

/** `GET /api/gog/library?user=`: every page's games, in delivery order (GOG's `recent_playtime` sort). */
export interface GogLibraryResponse {
  readonly items: readonly GogGame[];
}

/** `GET /api/gog/wishlist?user=`: the games in delivery order (date added). */
export interface GogWishlistResponse {
  readonly items: readonly GogGame[];
  /**
   * How many games GOG says the wishlist holds, set only when fewer were delivered: the later pages
   * failed, so only the first came, or there were more than the server reads (§6).
   */
  readonly total?: number;
}

/** A GOG profile URL, `gog.com/u/<name>` with any language segment or page after it. */
const PROFILE_URL = /gog\.com\/(?:[a-z]{2}(?:-[a-z]{2})?\/)?u\/([^/?#]+)/i;

/**
 * The profile name a GOG profile text names: a profile URL's name, or the text itself, trimmed. Undefined
 * when that isn't a GOG profile name.
 */
export function gogUserOf(text: string): string | undefined {
  const trimmed = text.trim();
  const fromUrl = PROFILE_URL.exec(trimmed)?.[1];
  let name = fromUrl ?? trimmed;
  try {
    name = decodeURIComponent(name);
  } catch {
    return undefined;
  }
  return GOG_USERNAME.test(name) ? name : undefined;
}

/**
 * The store paths more than one game of a delivery shares: a pack's page (measurements/G1.md §1), whose
 * games each get their own Target URL, `gogPackGameUrl`.
 */
export function gogPackSlugs(games: readonly GogGame[]): ReadonlySet<string> {
  const seen = new Set<string>();
  const shared = new Set<string>();
  for (const { slug } of games) (seen.has(slug) ? shared : seen).add(slug);
  return shared;
}
