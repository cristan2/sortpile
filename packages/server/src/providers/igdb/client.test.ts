import { afterEach, describe, expect, it } from "vitest";
import { UncachedError } from "../../cache.ts";
import {
  fakeIgdb,
  IGDB_TEST_ENV,
  igdbFixture,
  IGDB_TEST_TOKEN,
  type FakeIgdb,
} from "../../../test/fake-igdb.ts";
import {
  apicalypseString,
  createIgdbClient,
  CREDENTIALS_REFUSED,
  NO_CREDENTIALS,
  TOKEN_RENEW_MARGIN_MS,
  TOKEN_REFUSED,
} from "./client.ts";

const PORTAL_2 = 'fields name,slug; where slug = ("portal-2"); limit 500;';
const fakes: FakeIgdb[] = [];
afterEach(() => {
  for (const fake of fakes.splice(0))
    expect(fake.unanswered, "requests without a fixture").toEqual([]);
});

function setUp(env: Record<string, string> = IGDB_TEST_ENV) {
  const fake = fakeIgdb();
  fakes.push(fake);
  let clock = 1_000_000;
  const client = createIgdbClient({
    env,
    fetch: fake.fetch,
    now: () => clock,
  });
  return {
    fake,
    client,
    advance: (ms: number) => (clock += ms),
  };
}

async function failure(promise: Promise<unknown>): Promise<unknown> {
  return promise.then(
    () => "resolved",
    (error: unknown) => error,
  );
}

describe("createIgdbClient", () => {
  it("gets a token from the client credentials in a form body, then queries IGDB with it", async () => {
    const { fake, client } = setUp();
    const rows = await client.query("games", PORTAL_2);
    expect(rows).toHaveLength(1);
    expect(fake.tokenRequests).toBe(1);
    expect(fake.queries).toEqual([`games: ${PORTAL_2}`]);
    // The secret travels only in the token request's body, never in a URL.
    const withSecret = fake.sent.filter((s) =>
      s.includes(IGDB_TEST_ENV.TWITCH_CLIENT_SECRET),
    );
    expect(withSecret).toHaveLength(1);
    expect(withSecret[0]).toMatch(/^https:\/\/id\.twitch\.tv\/oauth2\/token /);
  });

  it("keeps the token in memory, sharing one token request among concurrent queries", async () => {
    const { fake, client } = setUp();
    await Promise.all([
      client.query("games", PORTAL_2),
      client.query("games", PORTAL_2),
    ]);
    await client.query("games", PORTAL_2);
    expect(fake.tokenRequests).toBe(1);
  });

  it("renews the token a margin before it expires", async () => {
    const { fake, client, advance } = setUp();
    const expiresIn = 3 * 24 * 60 * 60; // seconds
    fake.expiresIn = expiresIn;
    await client.query("games", PORTAL_2);
    advance(expiresIn * 1000 - TOKEN_RENEW_MARGIN_MS - 1);
    await client.query("games", PORTAL_2);
    expect(fake.tokenRequests).toBe(1);
    advance(1);
    await client.query("games", PORTAL_2);
    expect(fake.tokenRequests).toBe(2);
  });

  it("keeps a token living less than the margin for half its life, not one query", async () => {
    const { fake, client, advance } = setUp();
    const expiresIn = 60 * 60; // seconds: an hour, well under the margin
    fake.expiresIn = expiresIn;
    await client.query("games", PORTAL_2);
    advance((expiresIn * 1000) / 2 - 1);
    await client.query("games", PORTAL_2);
    expect(fake.tokenRequests).toBe(1);
    advance(1);
    await client.query("games", PORTAL_2);
    expect(fake.tokenRequests).toBe(2);
  });

  it("gets a new token once when IGDB refuses the one it has", async () => {
    const { fake, client } = setUp();
    fake.tokenOf = (n) => `token-${n}`;
    await client.query("games", PORTAL_2);
    fake.revoked.add("token-1");
    expect(await client.query("games", PORTAL_2)).toHaveLength(1);
    expect(fake.tokenRequests).toBe(2);
  });

  it("fails with TOKEN_REFUSED when IGDB refuses a fresh token too", async () => {
    const { fake, client } = setUp();
    fake.tokenOf = (n) => `token-${n}`;
    fake.revoked.add("token-1").add("token-2");
    const error = await failure(client.query("games", PORTAL_2));
    expect(error).toBeInstanceOf(UncachedError);
    expect((error as Error).message).toBe(TOKEN_REFUSED);
  });

  it("fails with NO_CREDENTIALS, asking nothing, when either key is missing", async () => {
    for (const env of [
      {},
      { TWITCH_CLIENT_ID: IGDB_TEST_ENV.TWITCH_CLIENT_ID },
      { TWITCH_CLIENT_SECRET: " " },
    ]) {
      const { fake, client } = setUp(env);
      const error = await failure(client.query("games", PORTAL_2));
      expect(error).toBeInstanceOf(UncachedError);
      expect((error as Error).message).toBe(NO_CREDENTIALS);
      expect(fake.sent).toEqual([]);
    }
  });

  it("fails with CREDENTIALS_REFUSED, naming no value, when Twitch refuses the secret", async () => {
    const { client } = setUp({
      ...IGDB_TEST_ENV,
      TWITCH_CLIENT_SECRET: "wrong-secret",
    });
    const error = await failure(client.query("games", PORTAL_2));
    expect(error).toBeInstanceOf(UncachedError);
    expect((error as Error).message).toBe(CREDENTIALS_REFUSED);
    expect((error as Error).message).not.toContain("wrong-secret");
  });

  it("fails without quoting the request when IGDB is down, refuses the query or garbles its answer", async () => {
    const { fake, client } = setUp();
    for (const [response, message] of [
      [new Response("[]", { status: 500 }), "IGDB answered HTTP 500"],
      [
        Response.json(igdbFixture("invalid-field.json"), { status: 400 }),
        "IGDB answered HTTP 400",
      ],
      [new Response("not json"), "IGDB's answer wasn't a list"],
      [Response.json({ rows: [] }), "IGDB's answer wasn't a list"],
    ] as const) {
      fake.override = () => response.clone();
      const error = await failure(client.query("games", PORTAL_2));
      expect(error).toBeInstanceOf(UncachedError);
      expect((error as Error).message).toContain(message);
      expect((error as Error).message).not.toContain(IGDB_TEST_TOKEN);
    }
  });
});

describe("apicalypseString", () => {
  it("quotes a string, escaping quotes and backslashes", () => {
    expect(apicalypseString("620")).toBe('"620"');
    expect(apicalypseString('a"b\\c')).toBe('"a\\"b\\\\c"');
  });
});
