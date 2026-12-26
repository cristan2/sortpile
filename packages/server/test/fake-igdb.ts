// Test-only: replays G2's recorded Twitch and IGDB answers (`fixtures/igdb/`, docs/measurements/G1.md §5).
import { readFileSync } from "node:fs";

const FIXTURES = new URL("fixtures/igdb/", import.meta.url);

/** The credentials the fake accepts. Not real ones. */
export const IGDB_TEST_ENV = {
  TWITCH_CLIENT_ID: "test-twitch-client-id",
  TWITCH_CLIENT_SECRET: "test-twitch-client-secret",
} as const;

/** The token `token.json` holds in place of the real one. */
export const IGDB_TEST_TOKEN = "test-igdb-access-token";

export function igdbFixture(name: string): unknown {
  return JSON.parse(readFileSync(new URL(name, FIXTURES), "utf8"));
}

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

export interface FakeIgdb {
  readonly fetch: typeof fetch;
  /** Token requests made. */
  tokenRequests: number;
  /** The Apicalypse bodies sent to IGDB, with their endpoint: `games: fields …`. */
  readonly queries: string[];
  /** Everything sent, headers and bodies, as text: tests check no secret leaves except where it must. */
  readonly sent: string[];
  /** Requests with no fixture; a test fails if any is left. */
  readonly unanswered: string[];
  /** When set, answers IGDB's queries instead of the fixtures. */
  override?: () => Response;
  /** Tokens IGDB refuses from now on, as if revoked. */
  readonly revoked: Set<string>;
  /** The `expires_in` the token endpoint gives; `token.json`'s when unset. */
  expiresIn?: number;
  /** A token the token endpoint gives in place of `IGDB_TEST_TOKEN`, numbered by request. */
  tokenOf?: (request: number) => string;
}

/** The uids and slugs the recorded queries asked for: anything else has no recorded answer. */
const RECORDED_UIDS = new Set([
  "620",
  "413150",
  "1145350",
  "1145360",
  "99999999",
]);
/** The game ids the recorded `game_time_to_beats` query asked for. The last has no row. */
const RECORDED_TIMES = new Set(["72", "15894", "293842", "99999999"]);
const RECORDED_SLUGS = new Set([
  "portal-2",
  "hades",
  "wubble-bubbles",
  "no-such-game-for-sortpile",
]);

/** The values of `uid = ("1","2")` or `slug = ("a")` in a recorded query's `where`. */
function listed(body: string, field: string): Set<string> {
  const list = new RegExp(`${field} = \\(([^)]*)\\)`).exec(body)?.[1] ?? "";
  return new Set([...list.matchAll(/"([^"]*)"/g)].map((m) => m[1] as string));
}

/**
 * Twitch's token endpoint answers `token.json` for `IGDB_TEST_ENV`'s credentials, and the recorded 403
 * for any other secret. IGDB answers 401 (`unauthorized.json`) for any other token than the one given,
 * `external_games` with source 1 the rows of `external-games-steam.json` for the uids asked, and `games`
 * the rows of `games-by-slug.json` for the slugs asked, and `game_time_to_beats` the rows of
 * `game-time-to-beats.json` for the game ids asked: the recorded answers to those very queries.
 */
export function fakeIgdb(): FakeIgdb {
  const fake: FakeIgdb = {
    tokenRequests: 0,
    queries: [],
    sent: [],
    unanswered: [],
    revoked: new Set(),
    fetch: async (input, init) => {
      const url = new URL(
        typeof input === "string" || input instanceof URL ? input : input.url,
      );
      const headers = new Headers(init?.headers);
      const body = typeof init?.body === "string" ? init.body : "";
      fake.sent.push(
        `${url.href} ${JSON.stringify([...headers.entries()])} ${body}`,
      );
      if (url.href === "https://id.twitch.tv/oauth2/token") {
        fake.tokenRequests++;
        const form = new URLSearchParams(body);
        if (
          form.get("client_id") !== IGDB_TEST_ENV.TWITCH_CLIENT_ID ||
          form.get("client_secret") !== IGDB_TEST_ENV.TWITCH_CLIENT_SECRET ||
          form.get("grant_type") !== "client_credentials"
        ) {
          return json(igdbFixture("token-refused.json"), 403);
        }
        const recorded = igdbFixture("token.json") as Record<string, unknown>;
        return json({
          ...recorded,
          access_token: fake.tokenOf?.(fake.tokenRequests) ?? IGDB_TEST_TOKEN,
          ...(fake.expiresIn === undefined
            ? {}
            : { expires_in: fake.expiresIn }),
        });
      }
      const endpoint = /^\/v4\/(\w+)$/.exec(url.pathname)?.[1];
      if (url.host !== "api.igdb.com" || endpoint === undefined) {
        fake.unanswered.push(url.href);
        throw new Error("no fixture");
      }
      fake.queries.push(`${endpoint}: ${body}`);
      const token = headers.get("authorization")?.replace(/^Bearer /, "");
      if (
        headers.get("client-id") !== IGDB_TEST_ENV.TWITCH_CLIENT_ID ||
        token === undefined ||
        fake.revoked.has(token) ||
        !(token === IGDB_TEST_TOKEN || fake.tokenOf !== undefined)
      ) {
        return json(igdbFixture("unauthorized.json"), 401);
      }
      if (fake.override !== undefined) return fake.override();
      if (
        endpoint === "external_games" &&
        body.includes("external_game_source = 1 ")
      ) {
        const uids = listed(body, "uid");
        if (![...uids].every((uid) => RECORDED_UIDS.has(uid))) {
          fake.unanswered.push(`${endpoint}: ${body}`);
          throw new Error("no fixture");
        }
        const rows = igdbFixture("external-games-steam.json") as {
          uid: string;
        }[];
        return json(rows.filter((row) => uids.has(row.uid)));
      }
      if (endpoint === "games") {
        const slugs = listed(body, "slug");
        if (![...slugs].every((slug) => RECORDED_SLUGS.has(slug))) {
          fake.unanswered.push(`${endpoint}: ${body}`);
          throw new Error("no fixture");
        }
        const rows = igdbFixture("games-by-slug.json") as { slug: string }[];
        return json(rows.filter((row) => slugs.has(row.slug)));
      }
      if (endpoint === "game_time_to_beats") {
        const ids = new Set(
          /game_id = \(([\d,]+)\)/.exec(body)?.[1]?.split(",") ?? [],
        );
        if (ids.size > 0 && [...ids].every((id) => RECORDED_TIMES.has(id))) {
          const rows = igdbFixture("game-time-to-beats.json") as {
            game_id: number;
          }[];
          return json(rows.filter((row) => ids.has(String(row.game_id))));
        }
      }
      fake.unanswered.push(`${endpoint}: ${body}`);
      throw new Error("no fixture");
    },
  };
  return fake;
}
