// Signing in and the gate (SPEC §12.7), through the whole app. The real Steam is never asked: a made-up
// one answers, and it confirms everything unless a test says otherwise, so that a refusal can only come
// from the check under test.
import { WELCOME_PATH } from "@sortpile/core";
import { cpSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, afterEach, describe, expect, it, vi } from "vitest";
import { createApp, type AppOptions, type AppServices } from "../app.ts";
import { clientAddress, CLIENT_ADDRESS_HEADER } from "../client-address.ts";
import type { AccessSettings } from "../config.ts";
import { RequestLimiter } from "../limiter.ts";
import { limitedPerson } from "./access.ts";
import { SESSION_MS, Sessions, type Person } from "./session.ts";
import { STEAM_OPENID_ENDPOINT } from "./steam-openid.ts";

const ORIGIN = "https://sortpile.example";
const PASSWORD = "made-up-password";
const STEAM_ID = "76561190000000001";
const BLOCKED_ID = "76561190000000002";
const OTHER_ID = "76561190000000003";
const STEAM_ONLY: AccessSettings = {
  sessionSecret: "made-up-session-secret-of-40-characters!",
  origin: ORIGIN,
  steamSignIn: true,
  blockedSteamIds: new Set([BLOCKED_ID]),
};
const SETTINGS: AccessSettings = { ...STEAM_ONLY, password: PASSWORD };
const PASSWORD_ONLY: AccessSettings = { ...SETTINGS, steamSignIn: false };

const SESSION = "__Host-sortpile-session";
const STATE = "__Host-sortpile-sign-in";

/** A built web app: a made-up app, and the real landing page. */
const webDist = mkdtempSync(join(tmpdir(), "sortpile-web-"));
cpSync(
  fileURLToPath(new URL("../../../web/landing.html", import.meta.url)),
  join(webDist, "landing.html"),
);
writeFileSync(join(webDist, "index.html"), "<title>the app</title>");
writeFileSync(join(webDist, "share.html"), "<title>a Share link</title>");
mkdirSync(join(webDist, "assets"));
writeFileSync(join(webDist, "assets", "app.js"), "// the script");
afterAll(() => rmSync(webDist, { recursive: true }));
afterEach(() => vi.restoreAllMocks());

/** A Steam that gives this answer to every request to confirm a sign-in. */
const steamSays = (text: string, status = 200) =>
  vi.fn<typeof fetch>(async () => new Response(text, { status }));
const VALID = "ns:http://specs.openid.net/auth/2.0\nis_valid:true\n";

interface Setup {
  settings?: AccessSettings;
  steam?: typeof fetch;
  now?: () => number;
  maxAttempts?: number;
  options?: AppOptions;
}

function app(setup: Setup = {}) {
  const services = {
    steam: { resolve: async () => ({ steamId: STEAM_ID }) },
  } as unknown as AppServices;
  const { settings = SETTINGS, steam = steamSays(VALID), maxAttempts } = setup;
  return createApp(services, {
    webDist,
    access: {
      settings,
      fetch: steam,
      ...(setup.now && { now: setup.now }),
      signInLimiter:
        maxAttempts === undefined
          ? undefined
          : new RequestLimiter({
              person: clientAddress,
              maxRequests: maxAttempts,
            }),
    },
    ...setup.options,
  });
}
type App = ReturnType<typeof app>;

const STEAM_PERSON: Person = { way: "steam", steamId: STEAM_ID };
const PASSWORD_PERSON: Person = { way: "password" };

/** The headers of a request with `person`'s session, opened at `now`. */
const signedIn = (person: Person, settings = SETTINGS, now = Date.now()) => ({
  cookie: `${SESSION}=${new Sessions(settings, () => now).open(person)}`,
});

/** The cookies an answer sets, by name: each one's value, then its attributes. */
function cookiesOf(res: Response): Map<string, string[]> {
  return new Map(
    res.headers.getSetCookie().map((line) => {
      const [pair = "", ...attributes] = line.split("; ");
      const at = pair.indexOf("=");
      return [pair.slice(0, at), [pair.slice(at + 1), ...attributes]];
    }),
  );
}

/** Starts a Steam sign-in, and gives its state and where it sends the person. */
async function start(target: App) {
  const res = await target.request("/auth/steam");
  const url = new URL(res.headers.get("location") ?? "");
  const [state = ""] = cookiesOf(res).get(STATE) ?? [];
  return { res, url, state };
}

const ID = "https://steamcommunity.com/openid/id/";

/** Steam's answer to a sign-in with `state`, as it adds it to the address. */
function steamAnswer(state: string, steamId = STEAM_ID): URLSearchParams {
  return new URLSearchParams({
    state,
    "openid.ns": "http://specs.openid.net/auth/2.0",
    "openid.mode": "id_res",
    "openid.op_endpoint": STEAM_OPENID_ENDPOINT,
    "openid.claimed_id": ID + steamId,
    "openid.identity": ID + steamId,
    "openid.return_to": `${ORIGIN}/auth/steam/return?state=${state}`,
    "openid.response_nonce": "2026-12-20T10:00:00Zmade+up/nonce=",
    "openid.assoc_handle": "1234567890",
    "openid.signed":
      "signed,op_endpoint,claimed_id,identity,return_to,response_nonce,assoc_handle",
    "openid.sig": "bWFkZSt1cC9zaWc=",
  });
}

const comeBack = (
  target: App,
  answer: URLSearchParams,
  state: string | undefined,
  headers: Record<string, string> = {},
) =>
  target.request(`/auth/steam/return?${answer}`, {
    headers: {
      ...headers,
      ...(state !== undefined && { cookie: `${STATE}=${state}` }),
    },
  });

const sendPassword = (
  target: App,
  password: string,
  headers: Record<string, string> = { origin: ORIGIN },
) =>
  target.request("/auth/password", {
    method: "POST",
    headers: {
      "content-type": "application/x-www-form-urlencoded",
      ...headers,
    },
    body: String(new URLSearchParams({ password })),
  });

function expectRefused(res: Response, location: string) {
  expect(res.headers.get("location")).toBe(location);
  expect(cookiesOf(res).has(SESSION)).toBe(false);
}

describe("signing in through Steam", () => {
  it("sends the person to Steam with a new state each time", async () => {
    const target = app();
    const { res, url, state } = await start(target);
    expect(res.status).toBe(302);
    expect(url.origin + url.pathname).toBe(STEAM_OPENID_ENDPOINT);
    const select = "http://specs.openid.net/auth/2.0/identifier_select";
    expect(Object.fromEntries(url.searchParams)).toEqual({
      "openid.ns": "http://specs.openid.net/auth/2.0",
      "openid.mode": "checkid_setup",
      "openid.return_to": `${ORIGIN}/auth/steam/return?state=${state}`,
      "openid.realm": ORIGIN,
      "openid.identity": select,
      "openid.claimed_id": select,
    });
    expect(state).toMatch(/^[\w-]{43}$/);
    expect(cookiesOf(res).get(STATE)?.slice(1).sort()).toEqual([
      "HttpOnly",
      "Max-Age=600",
      "Path=/",
      "SameSite=Lax",
      "Secure",
    ]);
    expect((await start(target)).state).not.toBe(state);
  });

  it("signs in the person Steam confirms, and forgets the state", async () => {
    const steam = steamSays(VALID);
    const target = app({ steam });
    const { state } = await start(target);
    const res = await comeBack(target, steamAnswer(state), state);
    expect(res.status).toBe(302);
    expect(res.headers.get("location")).toBe("/");
    const cookies = cookiesOf(res);
    expect(cookies.get(STATE)).toEqual(
      expect.arrayContaining(["", "Max-Age=0"]),
    );
    const [session, ...attributes] = cookies.get(SESSION) ?? [];
    expect(attributes.sort()).toEqual([
      "HttpOnly",
      `Max-Age=${30 * 24 * 60 * 60}`,
      "Path=/",
      "SameSite=Lax",
      "Secure",
    ]);
    const who = await target.request("/api/session", {
      headers: { cookie: `${SESSION}=${session}` },
    });
    expect(await who.json()).toEqual({ access: "steam", steamId: STEAM_ID });

    expect(steam).toHaveBeenCalledOnce();
    const [url, init] = steam.mock.calls[0] ?? [];
    expect(url).toBe(STEAM_OPENID_ENDPOINT);
    expect(init).toMatchObject({ method: "POST", redirect: "error" });
    const expected = steamAnswer(state);
    expected.delete("state");
    expected.set("openid.mode", "check_authentication");
    expect(Object.fromEntries(init?.body as URLSearchParams)).toEqual(
      Object.fromEntries(expected),
    );
  });

  it("uses plain cookies with an http origin, as on localhost", async () => {
    const settings = { ...SETTINGS, origin: "http://localhost:8080" };
    const res = await app({ settings }).request("/auth/steam");
    const cookie = cookiesOf(res).get("sortpile-sign-in");
    expect(cookie).toContain("HttpOnly");
    expect(cookie).not.toContain("Secure");
  });

  // Each changes one thing in an answer that is otherwise right, and that this Steam confirms.
  type Change = (answer: URLSearchParams) => void;
  const set =
    (name: string, value: string): Change =>
    (answer) =>
      answer.set(`openid.${name}`, value);
  const repeat =
    (name: string): Change =>
    (answer) =>
      answer.append(name, answer.get(name) ?? "");
  const unsign =
    (name: string): Change =>
    (answer) =>
      answer.set(
        "openid.signed",
        (answer.get("openid.signed") ?? "")
          .split(",")
          .filter((field) => field !== name)
          .join(),
      );
  const otherState = "x".repeat(43);
  const changes: [string, Change][] = [
    ["another state", (a) => a.set("state", otherState)],
    ["no state", (a) => a.delete("state")],
    ["a mode other than id_res", set("mode", "cancel")],
    ["no mode", (a) => a.delete("openid.mode")],
    ["another endpoint", set("op_endpoint", "https://evil.example/login")],
    [
      "another sign-in's return address",
      set("return_to", `${ORIGIN}/auth/steam/return?state=${otherState}`),
    ],
    [
      "another site's return address",
      (a) =>
        a.set(
          "openid.return_to",
          `https://evil.example/auth/steam/return?state=${a.get("state")}`,
        ),
    ],
    ["op_endpoint not signed", unsign("op_endpoint")],
    ["claimed_id not signed", unsign("claimed_id")],
    ["identity not signed", unsign("identity")],
    ["return_to not signed", unsign("return_to")],
    ["response_nonce not signed", unsign("response_nonce")],
    ["assoc_handle not signed", unsign("assoc_handle")],
    ["nothing signed", (a) => a.delete("openid.signed")],
    ["claimed_id twice", repeat("openid.claimed_id")],
    ["mode twice", repeat("openid.mode")],
    ["sig twice", repeat("openid.sig")],
    [
      "an unknown parameter twice",
      (a) => {
        a.append("openid.other", "1");
        a.append("openid.other", "2");
      },
    ],
    ["a line break in a field", set("response_nonce", "a\nclaimed_id:b")],
    ["no claimed_id", (a) => a.delete("openid.claimed_id")],
    ["an id of 16 digits", set("claimed_id", ID + STEAM_ID.slice(1))],
    ["an id of 18 digits", set("claimed_id", `${ID}${STEAM_ID}1`)],
    ["text after the id", set("claimed_id", `${ID}${STEAM_ID}/`)],
    ["text before the id", set("claimed_id", `x${ID}${STEAM_ID}`)],
    [
      "an id of another site",
      set("claimed_id", `https://evil.example/openid/id/${STEAM_ID}`),
    ],
    [
      "an id of a site with a similar name",
      set("claimed_id", `https://steamcommunityxcom/openid/id/${STEAM_ID}`),
    ],
    [
      "an id over http",
      set("claimed_id", `http://steamcommunity.com/openid/id/${STEAM_ID}`),
    ],
  ];
  it.each(changes)("refuses %s, without asking Steam", async (_, change) => {
    const steam = steamSays(VALID);
    const target = app({ steam });
    const { state } = await start(target);
    const answer = steamAnswer(state);
    change(answer);
    const res = await comeBack(target, answer, state);
    expectRefused(res, "/#signin-failed");
    expect(cookiesOf(res).get(STATE)).toContain("Max-Age=0");
    expect(steam).not.toHaveBeenCalled();
  });

  it("refuses an answer in a browser that didn't start the sign-in", async () => {
    const steam = steamSays(VALID);
    const target = app({ steam });
    const { state } = await start(target);
    for (const cookie of [undefined, "", otherState])
      expectRefused(
        await comeBack(target, steamAnswer(state), cookie),
        "/#signin-failed",
      );
    // No state on both sides is no match.
    const stateless = await comeBack(target, steamAnswer(""), "");
    expectRefused(stateless, "/#signin-failed");
    expect(steam).not.toHaveBeenCalled();
  });

  it.each([
    ["says no", steamSays("ns:x\nis_valid:false\n")],
    ["says nothing of it", steamSays("")],
    [
      "says it inside another line",
      steamSays("x:is_valid:true\nis_valid:true1"),
    ],
    ["fails", steamSays(VALID, 500)],
    ["is out of reach", async () => Promise.reject(new TypeError(STEAM_ID))],
  ])("refuses an answer when Steam %s", async (_, steam) => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    const target = app({ steam });
    const { state } = await start(target);
    const res = await comeBack(target, steamAnswer(state), state);
    expectRefused(res, "/#signin-failed");
    expect(JSON.stringify(log.mock.calls)).not.toContain(STEAM_ID);
  });

  it("passes on to Steam only the fields it read itself", async () => {
    const steam = steamSays(VALID);
    const target = app({ steam });
    const { state } = await start(target);
    const answer = steamAnswer(state);
    // PHP would take each for `openid.claimed_id`.
    for (const name of ["openid_claimed_id", "openid.claimed.id"])
      answer.append(name, ID + OTHER_ID);
    await comeBack(target, answer, state);
    const body = steam.mock.calls[0]?.[1]?.body as URLSearchParams;
    expect([...body.keys()].sort()).toEqual(
      [...steamAnswer(state).keys()].filter((name) => name !== "state").sort(),
    );
  });

  it("refuses a blocked steamID64", async () => {
    const target = app();
    const { state } = await start(target);
    const res = await comeBack(target, steamAnswer(state, BLOCKED_ID), state);
    expectRefused(res, "/#blocked");
  });
});

describe("signing in with the password", () => {
  it("opens a session", async () => {
    const target = app();
    const res = await sendPassword(target, PASSWORD);
    expect(res.status).toBe(303);
    expect(res.headers.get("location")).toBe("/");
    const [session] = cookiesOf(res).get(SESSION) ?? [];
    const who = await target.request("/api/session", {
      headers: { cookie: `${SESSION}=${session}` },
    });
    expect(await who.json()).toEqual({ access: "password" });
  });

  it.each(["", "wrong", `${PASSWORD} `, PASSWORD.toUpperCase()])(
    "refuses %j",
    async (password) => {
      expectRefused(await sendPassword(app(), password), "/#wrong-password");
    },
  );

  it("refuses a form without a password, or too large", async () => {
    const send = (body: string) =>
      app().request("/auth/password", {
        method: "POST",
        headers: { origin: ORIGIN },
        body,
      });
    expectRefused(await send(""), "/#wrong-password");
    expect((await send(`password=${"x".repeat(5000)}`)).status).toBe(413);
  });
});

describe("signing out", () => {
  it("clears the cookie and shows the landing page", async () => {
    const res = await app().request("/auth/sign-out", {
      method: "POST",
      headers: { origin: ORIGIN, ...signedIn(STEAM_PERSON) },
    });
    expect(res.status).toBe(303);
    expect(res.headers.get("location")).toBe(WELCOME_PATH);
    expect(cookiesOf(res).get(SESSION)).toEqual(
      expect.arrayContaining(["", "Max-Age=0", "Path=/", "Secure"]),
    );
  });
});

describe("a form of another site", () => {
  it.each([
    undefined,
    "null",
    "https://evil.example",
    `${ORIGIN}.evil.example`,
  ])("neither signs in nor out, from the origin %j", async (origin) => {
    const headers: Record<string, string> =
      origin === undefined ? {} : { origin };
    const target = app();
    for (const res of [
      await sendPassword(target, PASSWORD, headers),
      await target.request("/auth/sign-out", { method: "POST", headers }),
    ]) {
      expect(res.status).toBe(403);
      expect(cookiesOf(res).size).toBe(0);
    }
  });
});

describe("the limit on attempts to sign in", () => {
  const from = (address: string) => ({
    origin: ORIGIN,
    [CLIENT_ADDRESS_HEADER]: address,
  });

  it("refuses one password too many, even the right one, and counts each client apart", async () => {
    const target = app({ maxAttempts: 2 });
    const send = (password: string, address: string) =>
      sendPassword(target, password, from(address));
    for (let i = 0; i < 2; i++)
      expectRefused(await send("wrong", "203.0.113.1"), "/#wrong-password");
    expectRefused(await send(PASSWORD, "203.0.113.1"), "/#too-many-attempts");
    const other = await send(PASSWORD, "203.0.113.2");
    expect(other.headers.get("location")).toBe("/");
  });

  it("asks Steam no more often than it allows, and doesn't count another site's links", async () => {
    const steam = steamSays("is_valid:false");
    const target = app({ maxAttempts: 1, steam });
    const { state } = await start(target);
    const back = (cookie: string) =>
      comeBack(target, steamAnswer(state), cookie, from("203.0.113.1"));
    for (let i = 0; i < 3; i++)
      expectRefused(await back("another"), "/#signin-failed");
    expectRefused(await back(state), "/#signin-failed");
    expectRefused(await back(state), "/#too-many-attempts");
    expect(steam).toHaveBeenCalledOnce();
  });
});

describe("a way in that is off", () => {
  it("answers 404 on Steam's paths, and the password still works", async () => {
    const target = app({ settings: PASSWORD_ONLY });
    for (const path of ["/auth/steam", "/auth/steam/return"])
      expect((await target.request(path)).status).toBe(404);
    const res = await sendPassword(target, PASSWORD);
    expect(res.headers.get("location")).toBe("/");
  });

  it("ends a Steam session from before Steam was turned off", async () => {
    const target = app({ settings: PASSWORD_ONLY });
    const headers = signedIn(STEAM_PERSON);
    const home = await target.request("/", { headers });
    expect(await home.text()).toContain("I have a password");
    const session = await target.request("/api/session", { headers });
    expect(session.status).toBe(401);
  });

  it("answers 404 on the password's path, and ends its sessions", async () => {
    const target = app({ settings: STEAM_ONLY });
    expect((await sendPassword(target, PASSWORD)).status).toBe(404);
    const headers = signedIn(PASSWORD_PERSON);
    const session = await target.request("/api/session", { headers });
    expect(session.status).toBe(401);
    expect((await start(target)).res.status).toBe(302);
  });

  it("is left out of the landing page", async () => {
    const page = async (settings: AccessSettings) =>
      (await app({ settings }).request("/")).text();
    const STEAM_PART = /\/auth\/steam|through Steam|Steam ID|Valve/;
    const PASSWORD_PART = /\/auth\/password|I have a password/;
    const both = await page(SETTINGS);
    expect(both).toMatch(STEAM_PART);
    expect(both).toMatch(PASSWORD_PART);
    expect(both).toContain("<details>");
    const passwordOnly = await page(PASSWORD_ONLY);
    expect(passwordOnly).not.toMatch(STEAM_PART);
    expect(passwordOnly).toMatch(PASSWORD_PART);
    expect(passwordOnly).toContain("<details open>");
    expect(passwordOnly).not.toContain("<details>");
    const steamOnly = await page(STEAM_ONLY);
    expect(steamOnly).toMatch(STEAM_PART);
    expect(steamOnly).not.toMatch(PASSWORD_PART);
  });

  it("leaves the cookie's lifetime and the pictures' hosts on the landing page", async () => {
    const days = SESSION_MS / (24 * 60 * 60 * 1000);
    for (const settings of [PASSWORD_ONLY, STEAM_ONLY]) {
      const page = await (await app({ settings }).request("/")).text();
      expect(page.replace(/\s+/g, " ")).toContain(
        `keeps a cookie in this browser for ${days} days`,
      );
      expect(page).toContain("sites see your IP address");
    }
  });
});

describe("the gate", () => {
  const isApp = (text: string) => text.includes("<title>the app</title>");
  const isLanding = (text: string) => text.includes('action="/auth/password"');

  it.each(["/api/health", WELCOME_PATH, `${WELCOME_PATH}/`, "/assets/app.js"])(
    "answers %s the same with and without a session",
    async (path) => {
      const target = app();
      const without = await target.request(path);
      const within = await target.request(path, {
        headers: signedIn(STEAM_PERSON),
      });
      expect([without.status, within.status]).toEqual([200, 200]);
      expect(await without.text()).toBe(await within.text());
    },
  );

  it("lets someone with a session sign in again", async () => {
    const target = app();
    const headers = signedIn(PASSWORD_PERSON);
    const steam = await target.request("/auth/steam", { headers });
    expect(steam.headers.get("location")).toContain(STEAM_OPENID_ENDPOINT);
    const password = await sendPassword(target, PASSWORD, {
      origin: ORIGIN,
      ...headers,
    });
    expect(password.headers.get("location")).toBe("/");
  });

  it("shows the landing page at / without a session, and the app with one", async () => {
    const target = app();
    for (const [headers, isRight] of [
      [{}, isLanding],
      [signedIn(STEAM_PERSON), isApp],
      [signedIn(PASSWORD_PERSON), isApp],
    ] as const) {
      const res = await target.request("/", { headers });
      expect(res.status).toBe(200);
      expect(res.headers.get("cache-control")).toBe("no-store");
      expect(isRight(await res.text())).toBe(true);
    }
  });

  it.each([
    "/api",
    "/api/session",
    "/api/steam/resolve?profile=a",
    "/api/nope",
    "/api/health/more",
  ])("answers %s with a 401 without a session", async (path) => {
    const target = app();
    const res = await target.request(path);
    expect(res.status).toBe(401);
    expect(await res.json()).toEqual({ error: expect.any(String) });
    const within = await target.request(path, {
      headers: signedIn(PASSWORD_PERSON),
    });
    expect(within.status).not.toBe(401);
  });

  it.each(["/api/previews", "/api/catalog/match", "/api/inspect"])(
    "answers a POST to %s with a 401 without a session",
    async (path) => {
      const target = app({ options: { debugToken: "made-up-token" } });
      const res = await target.request(path, { method: "POST", body: "{}" });
      expect(res.status).toBe(401);
    },
  );

  it("shows a Share link's page without a session, never listed and with no Referer sent", async () => {
    for (const path of ["/share/abc_-123", "/share/a/b", "/share/"]) {
      const res = await app().request(path);
      expect(res.status).toBe(200);
      expect(await res.text()).toContain("a Share link");
      expect(res.headers.get("x-robots-tag")).toBe("noindex");
      expect(res.headers.get("referrer-policy")).toBe("no-referrer");
      expect(res.headers.get("cache-control")).toBe("no-cache");
      expect(res.headers.get("set-cookie")).toBeNull();
    }
  });

  it.each([
    "/index.html",
    "//index.html",
    "/INDEX.HTML",
    "/%69ndex.html",
    "/index.html/",
    "/assets/..%2findex.html",
    "/landing.html",
    "/share.html",
    "/shared",
    "/boards",
    "/assets/nope.js",
    "/assets/",
    "/welcome/more",
  ])("sends %s to / without a session", async (path) => {
    const target = app();
    const res = await target.request(`${ORIGIN}${path}`);
    expect(res.status).toBe(302);
    expect(res.headers.get("location")).toBe("/");
    const within = await target.request(`${ORIGIN}${path}`, {
      headers: signedIn(STEAM_PERSON),
    });
    expect(within.headers.get("cache-control")).toBe("no-store");
    expect(isApp(await within.text())).toBe(true);
  });

  it("refuses a session that was changed, has ended, or is of a blocked id", async () => {
    const target = app();
    const good = signedIn(STEAM_PERSON).cookie;
    const oldPassword = { ...SETTINGS, password: "the-old-password" };
    for (const cookie of [
      good.replace(STEAM_ID, OTHER_ID),
      good.slice(0, -1) + (good.endsWith("A") ? "B" : "A"),
      good.replace("__Host-", ""),
      signedIn(STEAM_PERSON, SETTINGS, Date.now() - SESSION_MS).cookie,
      signedIn({ way: "steam", steamId: BLOCKED_ID }).cookie,
      signedIn(PASSWORD_PERSON, oldPassword).cookie,
    ]) {
      const res = await target.request("/api/session", { headers: { cookie } });
      expect(res.status).toBe(401);
      const home = await target.request("/", { headers: { cookie } });
      expect(isLanding(await home.text())).toBe(true);
    }
  });

  it("renews a session in use once less than half its time is left", async () => {
    let now = Date.now();
    const target = app({ now: () => now });
    const headers = signedIn(STEAM_PERSON, SETTINGS, now);
    const ask = () => target.request("/api/session", { headers });
    expect(cookiesOf(await ask()).size).toBe(0);
    now += SESSION_MS / 2 + 1;
    const [renewed] = cookiesOf(await ask()).get(SESSION) ?? [];
    now += SESSION_MS - 1;
    expect((await ask()).status).toBe(401);
    const later = await target.request("/api/session", {
      headers: { cookie: `${SESSION}=${renewed}` },
    });
    expect(await later.json()).toEqual({ access: "steam", steamId: STEAM_ID });
  });

  it("lets no cache keep who signed in", async () => {
    const res = await app().request("/api/session", {
      headers: signedIn(STEAM_PERSON),
    });
    expect(res.headers.get("cache-control")).toBe("no-store");
  });

  it("asks nobody to sign in with access control off", async () => {
    const open = createApp({} as AppServices, { webDist });
    expect(isApp(await (await open.request("/")).text())).toBe(true);
    const session = await open.request("/api/session");
    expect(await session.json()).toEqual({ access: "open" });
    expect((await open.request("/auth/steam")).status).toBe(404);
  });
});

describe("the request limit", () => {
  it("counts a person by steamID64, and a password session by address", async () => {
    const requestLimiter = new RequestLimiter({
      person: limitedPerson,
      maxRequests: 1,
    });
    const target = app({ options: { requestLimiter } });
    const ask = async (headers: Record<string, string>, address: string) => {
      const res = await target.request("/api/nope", {
        headers: { ...headers, [CLIENT_ADDRESS_HEADER]: address },
      });
      return res.status;
    };
    const other: Person = { way: "steam", steamId: OTHER_ID };
    // Without a session nothing is counted.
    expect(await ask({}, "203.0.113.1")).toBe(401);
    expect(await ask({}, "203.0.113.1")).toBe(401);
    expect(await ask(signedIn(STEAM_PERSON), "203.0.113.1")).toBe(404);
    expect(await ask(signedIn(STEAM_PERSON), "203.0.113.2")).toBe(429);
    expect(await ask(signedIn(other), "203.0.113.1")).toBe(404);
    expect(await ask(signedIn(PASSWORD_PERSON), "203.0.113.1")).toBe(404);
    expect(await ask(signedIn(PASSWORD_PERSON), "203.0.113.1")).toBe(429);
    expect(await ask(signedIn(PASSWORD_PERSON), "203.0.113.2")).toBe(404);
  });
});
