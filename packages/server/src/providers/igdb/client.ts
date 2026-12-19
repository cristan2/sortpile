// The IGDB client: Apicalypse queries to IGDB's v4 API with a Twitch app access token (SPEC §12.4, §12.6),
// shared by the IGDB provider and the catalog match endpoint. The token comes from the client credentials,
// is kept in memory only, and is renewed before it expires or when IGDB refuses it. Neither the
// credentials nor the token ever reach a message.
import { UncachedError } from "../../cache.ts";
import { hasKey, requireKey, type Env } from "../../env.ts";
import { recordingFetch } from "../../inspect/recorder.ts";

/** How long one call to Twitch or IGDB may take. */
export const IGDB_TIMEOUT_MS = 10_000;
/** IGDB's v4 API; an endpoint such as `games` follows. */
export const IGDB_API_URL = "https://api.igdb.com/v4/";
/** Twitch's token endpoint, for the client credentials grant. */
export const TWITCH_TOKEN_URL = "https://id.twitch.tv/oauth2/token";
/**
 * How long before its expiry a token is renewed. Twitch gives about 60 days (docs/measurements/G1.md §5),
 * so a day's margin never lets a request go out with a token about to lapse.
 */
export const TOKEN_RENEW_MARGIN_MS = 24 * 60 * 60 * 1000;
/** Most rows IGDB gives for one query, its `limit` at most (G1 §5). Also the most ids one query asks for. */
export const IGDB_MAX_ROWS = 500;

/** The answer when the client credentials aren't set. Not cached, so answers come once they are. */
export const NO_CREDENTIALS =
  "This server has no TWITCH_CLIENT_ID and TWITCH_CLIENT_SECRET for IGDB";
/** The answer when Twitch refuses the client credentials. Not cached: it's about this server. */
export const CREDENTIALS_REFUSED =
  "Twitch refused this server's TWITCH_CLIENT_ID and TWITCH_CLIENT_SECRET";
/** The answer when IGDB refuses a token Twitch just gave. */
export const TOKEN_REFUSED = "IGDB refused this server's Twitch token";

const ID_KEY = "TWITCH_CLIENT_ID";
const SECRET_KEY = "TWITCH_CLIENT_SECRET";
const MS_PER_SECOND = 1000;
const HTTP_UNAUTHORIZED = 401;
/** A token living less than twice `TOKEN_RENEW_MARGIN_MS` is renewed after this fraction of its life. */
const TOKEN_SHORT_LIFE_DIVISOR = 2;

export interface IgdbClientOptions {
  /** Where the Twitch credentials are read from, on every request. */
  readonly env?: Env;
  /** Replaceable in tests, which replay recorded answers. */
  readonly fetch?: typeof fetch;
  /** The clock in milliseconds, replaceable in tests. */
  readonly now?: () => number;
}

export interface IgdbClient {
  /**
   * IGDB's rows for an Apicalypse `body` sent to `endpoint` (`games`, `external_games`). Every failure is
   * an `UncachedError`: no credentials, refused ones, an invalid query, or a passing problem. No message
   * carries the credentials or the token.
   */
  query(endpoint: string, body: string): Promise<readonly unknown[]>;
}

interface Token {
  readonly value: string;
  /** When to stop using it, in milliseconds: its expiry less the margin. */
  readonly renewAt: number;
}

/** A string as an Apicalypse string literal. */
export function apicalypseString(value: string): string {
  return `"${value.replace(/\\/g, "\\\\").replace(/"/g, '\\"')}"`;
}

export function createIgdbClient(options: IgdbClientOptions = {}): IgdbClient {
  const env = options.env ?? process.env;
  // Recorded only while an inspection runs (§16.2).
  const fetchFn = recordingFetch(options.fetch ?? fetch);
  const now = options.now ?? Date.now;
  let token: Token | undefined;
  /** The token request under way, shared by every query that needs a token meanwhile. */
  let renewing: Promise<Token> | undefined;

  async function requestToken(): Promise<Token> {
    let response: Response;
    try {
      // In the body, as Twitch documents it, so the secret never sits in a URL.
      response = await fetchFn(TWITCH_TOKEN_URL, {
        method: "POST",
        headers: { "content-type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams({
          client_id: requireKey(ID_KEY, env),
          client_secret: requireKey(SECRET_KEY, env),
          grant_type: "client_credentials",
        }).toString(),
        signal: AbortSignal.timeout(IGDB_TIMEOUT_MS),
      });
    } catch {
      throw new UncachedError("Twitch didn't answer. Ask again later");
    }
    if (!response.ok) {
      // A wrong secret answers 403 (`test/fixtures/igdb/token-refused.json`).
      throw new UncachedError(CREDENTIALS_REFUSED);
    }
    const body: unknown = await response.json().catch(() => undefined);
    const { access_token: value, expires_in: expiresIn } =
      typeof body === "object" && body !== null
        ? (body as { access_token?: unknown; expires_in?: unknown })
        : {};
    if (
      typeof value !== "string" ||
      value === "" ||
      typeof expiresIn !== "number"
    ) {
      throw new UncachedError("Twitch gave no token. Ask again later");
    }
    // A token shorter-lived than twice the margin is renewed halfway through its life instead, so it
    // still serves the queries between: never one token request per query.
    const lifeMs = expiresIn * MS_PER_SECOND;
    return {
      value,
      renewAt:
        now() +
        Math.max(
          lifeMs - TOKEN_RENEW_MARGIN_MS,
          lifeMs / TOKEN_SHORT_LIFE_DIVISOR,
        ),
    };
  }

  /** A token still well within its life, from memory or a new one. */
  function currentToken(): Promise<Token> {
    if (token !== undefined && now() < token.renewAt)
      return Promise.resolve(token);
    renewing ??= requestToken()
      .then((fresh) => (token = fresh))
      .finally(() => (renewing = undefined));
    return renewing;
  }

  async function send(
    endpoint: string,
    body: string,
    bearer: Token,
  ): Promise<Response> {
    try {
      return await fetchFn(new URL(endpoint, IGDB_API_URL), {
        method: "POST",
        headers: {
          "client-id": requireKey(ID_KEY, env),
          authorization: `Bearer ${bearer.value}`,
          accept: "application/json",
          "content-type": "text/plain",
        },
        body,
        signal: AbortSignal.timeout(IGDB_TIMEOUT_MS),
      });
    } catch {
      // The error itself isn't quoted: nothing about the request may reach a message.
      throw new UncachedError("IGDB didn't answer. Ask again later");
    }
  }

  return {
    async query(endpoint, body) {
      if (!hasKey(ID_KEY, env) || !hasKey(SECRET_KEY, env)) {
        throw new UncachedError(NO_CREDENTIALS);
      }
      let bearer = await currentToken();
      let response = await send(endpoint, body, bearer);
      if (response.status === HTTP_UNAUTHORIZED) {
        // Revoked or lapsed early: one new token, one more try.
        if (token === bearer) token = undefined;
        bearer = await currentToken();
        response = await send(endpoint, body, bearer);
        if (response.status === HTTP_UNAUTHORIZED) {
          // Only the token refused: a query may have renewed it meanwhile.
          if (token === bearer) token = undefined;
          throw new UncachedError(TOKEN_REFUSED);
        }
      }
      if (!response.ok) {
        throw new UncachedError(
          `IGDB answered HTTP ${response.status}. Ask again later`,
        );
      }
      const rows: unknown = await response.json().catch(() => undefined);
      if (!Array.isArray(rows)) {
        throw new UncachedError("IGDB's answer wasn't a list. Ask again later");
      }
      return rows;
    },
  };
}
