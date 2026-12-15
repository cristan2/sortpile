// The IGDB provider: game previews and Provider tags for `igdb:game:<slug>` keys, from IGDB's `games`
// (SPEC §5.3). An Item shows one only in catalog mode, its catalog entry's URL being the IGDB page.
import {
  IGDB_GAME_KEY_PREFIX,
  SITE_NAMES,
  type FetchedPreview,
} from "@sortpile/core";
import type { Provider } from "../provider.ts";
import {
  apicalypseString,
  createIgdbClient,
  IGDB_MAX_ROWS,
  type IgdbClient,
} from "./client.ts";

/** Where IGDB serves images: a size, the `image_id` and `.jpg` follow. */
export const IGDB_IMAGE_BASE_URL = "https://images.igdb.com/igdb/image/upload/";
/** The cover size asked for: IGDB's `cover_big`, 264 × 374, enough for a Card's thumbnail. */
export const IGDB_COVER_SIZE = "t_cover_big";
/**
 * Fewest ratings for a rating *(default)*. Below it `total_rating` says little: IGDB gives some games a
 * `total_rating` with a `total_rating_count` of 0 (`test/fixtures/igdb/games-by-slug.json`).
 */
export const IGDB_MIN_RATING_COUNT = 5;
/** Keys in one task: one `games` query asks for them all, up to IGDB's most rows. */
export const IGDB_BATCH_SIZE = IGDB_MAX_ROWS;

/** The answer for a slug IGDB doesn't know. It is cached, like any fact about the game. */
export const NO_SUCH_GAME = "IGDB has no game with this slug";

const IGDB_KEY = /^igdb:game:([a-z0-9-]+)$/;
const MS_PER_SECOND = 1000;
/** The `YYYY-MM-DD` part of an ISO date. */
const ISO_DATE_LENGTH = 10;

/** The fields asked for, and read below. */
const GAME_FIELDS =
  "name,slug,cover.image_id,total_rating,total_rating_count,first_release_date,summary,genres.name";

export interface IgdbProviderOptions {
  /** The client, shared with the catalog match endpoint so both use one token. */
  readonly client?: IgdbClient;
  /** The clock in milliseconds, replaceable in tests. */
  readonly now?: () => number;
}

/** The parts of a `games` row that are read. Everything may be missing. */
interface Game {
  readonly name?: unknown;
  readonly slug?: unknown;
  readonly cover?: { readonly image_id?: unknown } | null;
  readonly total_rating?: unknown;
  readonly total_rating_count?: unknown;
  /** Unix seconds. */
  readonly first_release_date?: unknown;
  readonly summary?: unknown;
  readonly genres?: readonly { readonly name?: unknown }[] | null;
}

export function createIgdbProvider(
  options: IgdbProviderOptions = {},
): Provider {
  const client = options.client ?? createIgdbClient();
  const now = options.now ?? Date.now;
  return {
    name: "igdb",
    maxBatch: IGDB_BATCH_SIZE,
    handles: (key) => IGDB_KEY.test(key),
    async fetchMany(keys) {
      const results = new Map<string, FetchedPreview | Error>();
      const slugs: string[] = [];
      for (const key of keys) {
        const slug = IGDB_KEY.exec(key)?.[1];
        if (slug === undefined) results.set(key, new Error("Not an IGDB key"));
        else slugs.push(slug);
      }
      if (slugs.length === 0) return results;
      let rows: readonly unknown[];
      try {
        rows = await client.query(
          "games",
          `fields ${GAME_FIELDS}; where slug = (${slugs.map(apicalypseString).join(",")}); limit ${IGDB_MAX_ROWS};`,
        );
      } catch (error) {
        const failure =
          error instanceof Error ? error : new Error(String(error));
        for (const slug of slugs)
          results.set(IGDB_GAME_KEY_PREFIX + slug, failure);
        return results;
      }
      const fetchedAt = now();
      for (const row of rows) {
        if (typeof row !== "object" || row === null) continue;
        const game = row as Game;
        if (typeof game.slug !== "string" || typeof game.name !== "string")
          continue;
        results.set(
          IGDB_GAME_KEY_PREFIX + game.slug,
          previewOf(game, game.name, fetchedAt),
        );
      }
      for (const slug of slugs) {
        const key = IGDB_GAME_KEY_PREFIX + slug;
        if (!results.has(key)) results.set(key, new Error(NO_SUCH_GAME));
      }
      return results;
    },
  };
}

function previewOf(
  game: Game,
  title: string,
  fetchedAt: number,
): FetchedPreview {
  const imageId = game.cover?.image_id;
  const imageUrl =
    typeof imageId === "string" && imageId !== ""
      ? `${IGDB_IMAGE_BASE_URL}${IGDB_COVER_SIZE}/${imageId}.jpg`
      : undefined;
  const rated =
    typeof game.total_rating === "number" &&
    typeof game.total_rating_count === "number" &&
    game.total_rating_count >= IGDB_MIN_RATING_COUNT;
  const releaseDate =
    typeof game.first_release_date === "number"
      ? new Date(game.first_release_date * MS_PER_SECOND)
          .toISOString()
          .slice(0, ISO_DATE_LENGTH)
      : undefined;
  const description =
    typeof game.summary === "string" && game.summary !== ""
      ? game.summary
      : undefined;
  const providerTags = (game.genres ?? []).flatMap((genre) =>
    typeof genre.name === "string" && genre.name !== "" ? [genre.name] : [],
  );
  return {
    title,
    site: SITE_NAMES.igdb,
    ...(imageUrl === undefined ? {} : { imageUrl }),
    ...(rated ? { rating: Math.round(game.total_rating as number) } : {}),
    ...(releaseDate === undefined ? {} : { releaseDate }),
    ...(description === undefined ? {} : { description }),
    fetchedAt,
    providerTags,
  };
}
