// The GOG library and wishlist Sources (§6, G5): a public profile's games, through the sortpile server.
import {
  GOG_LIBRARY_PATH,
  GOG_WISHLIST_PATH,
  gogGameUrl,
  gogPackGameUrl,
  gogPackSlugs,
  gogUserOf,
  type GogGame,
  type GogLibraryResponse,
  type GogWishlistResponse,
  type RowPreview,
  type Source,
  type SourceKind,
  type SourceRow,
} from "@sortpile/core";
import {
  REFRESHES_BY_FETCH,
  PartialFetchError,
  type ResolvedConfig,
  type SourceAdapter,
  type SourceField,
} from "./adapter.ts";
import { getJson } from "./steamProfile.ts";

/** The config key of the GOG profile name. */
export const GOG_USER_KEY = "user";

export const GOG_PROFILE_FIELD: SourceField = {
  key: GOG_USER_KEY,
  label: "GOG profile",
  placeholder: "profile name or gog.com/u/ URL",
};

/** The site a GOG row's preview names, as the generic provider's GOG previews do (`og:site_name`). */
const GOG_SITE = "GOG.com";

/** A GOG Source's name (§6): `prefix`, then the profile name when there is one. */
export function gogSourceName(prefix: string, user?: string): string {
  return user === undefined || user === "" ? prefix : `${prefix}: ${user}`;
}

/** The row's title and cover, as a preview. */
function rowPreview(game: GogGame): RowPreview {
  return {
    title: game.title,
    site: GOG_SITE,
    ...(game.imageUrl === undefined ? {} : { imageUrl: game.imageUrl }),
  };
}

/**
 * The rows of a GOG delivery (§6), in delivery order with no rank. A game's Target URL is its store page,
 * `gog:slug:<slug>`, so the same game added by hand is the same Target URL, with the row's title and cover
 * as its fallback preview for a page that is gone. A game whose store path another game of the same
 * delivery shares (a pack's page, G1 §1) gets `gog:product:<id>` instead, with the row's title and cover as
 * its preview, never fetched. Every row asks its catalog entry with its product id.
 */
export function gogRows(games: readonly GogGame[]): SourceRow[] {
  const packs = gogPackSlugs(games);
  return games.map((game): SourceRow => {
    const catalogQuery = { gogProductId: game.productId };
    return packs.has(game.slug)
      ? {
          targetUrl: gogPackGameUrl(game.slug, game.productId),
          preview: rowPreview(game),
          catalogQuery,
        }
      : {
          targetUrl: gogGameUrl(game.slug),
          fallbackPreview: rowPreview(game),
          catalogQuery,
        };
  });
}

/** What the Pile header says when GOG gave only the wishlist's first page (§6). */
export function partialWishlistMessage(
  delivered: number,
  total: number,
): string {
  return `GOG returned only ${delivered} of ${total} games on this wishlist. Refresh to try again.`;
}

/** The profile as typed, read locally into its name: nothing to look up, unlike a Steam profile. */
function resolveGogProfile(
  prefix: string,
  config: Source["config"],
): Promise<ResolvedConfig> {
  const text = config[GOG_USER_KEY] ?? "";
  const user = gogUserOf(text);
  if (user === undefined)
    return Promise.reject(
      new Error(
        text.trim() === ""
          ? "Enter a GOG profile: its name or its gog.com/u/ URL."
          : `"${text.trim()}" isn't a GOG profile name or a gog.com/u/ URL.`,
      ),
    );
  return Promise.resolve({
    config: { [GOG_USER_KEY]: user },
    name: gogSourceName(prefix, user),
  });
}

function gogAdapter(
  kind: SourceKind & ("gog-library" | "gog-wishlist"),
  { label, about }: Pick<SourceAdapter, "label" | "about">,
  read: (user: string) => Promise<SourceRow[]>,
): SourceAdapter {
  return {
    kind,
    label,
    about,
    refreshes: REFRESHES_BY_FETCH,
    itemType: "game",
    fields: [GOG_PROFILE_FIELD],
    defaultName: (config) =>
      gogSourceName(label, gogUserOf(config[GOG_USER_KEY] ?? "")),
    resolve: (config) => resolveGogProfile(label, config),
    fetch: (config) => read(config[GOG_USER_KEY] ?? ""),
  };
}

/** The `gog-library` Source (§6): the games a public profile owns. `fetchFn` is replaceable in tests. */
export function createGogLibraryAdapter(
  fetchFn: typeof fetch = (...args) => fetch(...args),
): SourceAdapter {
  return gogAdapter(
    "gog-library",
    {
      label: "GOG library",
      about: "Copies the games a public GOG profile owns.",
    },
    async (user) =>
      gogRows(
        (await getJson<GogLibraryResponse>(fetchFn, GOG_LIBRARY_PATH, { user }))
          .items,
      ),
  );
}

/**
 * The `gog-wishlist` Source (§6). When GOG gave only its first page, the fetch rejects with a
 * `PartialFetchError` that carries those rows. `fetchFn` is replaceable in tests.
 */
export function createGogWishlistAdapter(
  fetchFn: typeof fetch = (...args) => fetch(...args),
): SourceAdapter {
  return gogAdapter(
    "gog-wishlist",
    {
      label: "GOG wishlist",
      about: "Copies the games on a public GOG wishlist.",
    },
    async (user) => {
      const response = await getJson<GogWishlistResponse>(
        fetchFn,
        GOG_WISHLIST_PATH,
        { user },
      );
      const rows = gogRows(response.items);
      if (response.total !== undefined && response.total > rows.length)
        throw new PartialFetchError(
          partialWishlistMessage(rows.length, response.total),
          rows,
        );
      return rows;
    },
  );
}

export const gogLibraryAdapter = createGogLibraryAdapter();
export const gogWishlistAdapter = createGogWishlistAdapter();
