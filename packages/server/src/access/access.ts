// Who may use the server (SPEC §12.7, ADR 0007): the ways to sign in, and the session each opens. A
// steamID64 is never logged.
import { Hono, type Context } from "hono";
import { bodyLimit } from "hono/body-limit";
import { deleteCookie, getCookie, setCookie } from "hono/cookie";
import type { CookieOptions } from "hono/utils/cookie";
import { randomBytes } from "node:crypto";
import { WELCOME_PATH } from "@sortpile/core";
import { clientAddress } from "../client-address.ts";
import type { AccessSettings } from "../config.ts";
import type { RequestLimiter } from "../limiter.ts";
import { isSecret } from "./secrets.ts";
import { SESSION_MS, Sessions, type Person } from "./session.ts";
import {
  isOwnSignIn,
  STEAM_RETURN_PATH,
  steamIdFrom,
  steamSignInUrl,
} from "./steam-openid.ts";

const SESSION_COOKIE = "sortpile-session";
/** Holds the random state of a Steam sign-in under way. */
const STATE_COOKIE = "sortpile-sign-in";
const STATE_BYTES = 32;
/** How long a person may take on Steam's page: 10 minutes. */
const STATE_SECONDS = 10 * 60;
const MS_PER_SECOND = 1000;
/** Largest password form taken, in bytes. */
const MAX_PASSWORD_BODY_BYTES = 4096;

/** The landing page with the message its fragment names (§7.10). */
const FAILED = {
  signIn: "/#signin-failed",
  blocked: "/#blocked",
  password: "/#wrong-password",
  attempts: "/#too-many-attempts",
} as const;

export interface AccessOptions {
  readonly settings: AccessSettings;
  /** Counts each client's attempts to sign in (§12.8). Missing, nothing is limited, as outside production. */
  readonly signInLimiter?: RequestLimiter<Context> | undefined;
  /** Asks Steam to confirm a sign-in. Replaceable in tests. */
  readonly fetch?: typeof fetch;
  /** The clock in milliseconds since 1970, replaceable in tests. */
  readonly now?: () => number;
}

export interface Access {
  /** The routes that sign people in and out. They need no session. */
  readonly routes: Hono;
  /** The person whose session the request carries, kept for `personOf`, or undefined. A session in use is renewed. */
  enter(c: Context): Person | undefined;
}

const PERSON = "person";

/** The person `enter` found for this request. */
export function personOf(c: Context): Person | undefined {
  return c.get(PERSON) as Person | undefined;
}

/** Whom a request counts for in the request limits (§12.8): a password is shared, so it names nobody. */
export function limitedPerson(c: Context): string {
  const person = personOf(c);
  return person?.way === "steam" ? `steam:${person.steamId}` : clientAddress(c);
}

export function createAccess(options: AccessOptions): Access {
  const { settings, signInLimiter } = options;
  const { origin, password } = settings;
  const sessions = new Sessions(settings, options.now);

  // With `https`, the prefix has the browser refuse the cookie from anywhere but this very address.
  const prefix = origin.startsWith("https:") ? "host" : undefined;
  const cookie: CookieOptions = {
    path: "/",
    httpOnly: true,
    sameSite: "Lax",
    ...(prefix && { secure: true, prefix }),
  };

  const openSession = (c: Context, person: Person) =>
    setCookie(c, SESSION_COOKIE, sessions.open(person), {
      ...cookie,
      maxAge: SESSION_MS / MS_PER_SECOND,
    });
  /** Counts an attempt to sign in, and says whether it is refused. */
  const isAttemptRefused = (c: Context) =>
    signInLimiter?.count(c) !== undefined;

  const routes = new Hono();
  routes.use("/auth/*", async (c, next) => {
    c.header("cache-control", "no-store");
    // A form of another site could otherwise sign the person in, or out. Browsers send `Origin` with every POST.
    if (c.req.method === "POST" && c.req.header("origin") !== origin)
      return c.text("This request didn't come from sortpile's own page.", 403);
    return next();
  });

  if (settings.steamSignIn) {
    routes.get("/auth/steam", (c) => {
      const state = randomBytes(STATE_BYTES).toString("base64url");
      setCookie(c, STATE_COOKIE, state, { ...cookie, maxAge: STATE_SECONDS });
      return c.redirect(steamSignInUrl(origin, state));
    });
    routes.get(STEAM_RETURN_PATH, async (c) => {
      const state = getCookie(c, STATE_COOKIE, prefix);
      deleteCookie(c, STATE_COOKIE, cookie);
      const answer = new URL(c.req.url).searchParams;
      if (!isOwnSignIn(answer, state)) return c.redirect(FAILED.signIn);
      // Counted only now, so that another site's links can't use up the person's attempts.
      if (isAttemptRefused(c)) return c.redirect(FAILED.attempts);
      const steamId = await steamIdFrom(answer, origin, state, options.fetch);
      if (steamId === undefined) return c.redirect(FAILED.signIn);
      const person: Person = { way: "steam", steamId };
      if (!sessions.allows(person)) return c.redirect(FAILED.blocked);
      openSession(c, person);
      return c.redirect("/");
    });
  }

  if (password !== undefined) {
    routes.post(
      "/auth/password",
      bodyLimit({
        maxSize: MAX_PASSWORD_BODY_BYTES,
        onError: (c) => c.text("The request body is too large", 413),
      }),
      async (c) => {
        if (isAttemptRefused(c)) return c.redirect(FAILED.attempts, 303);
        const form = new URLSearchParams(await c.req.text());
        if (!isSecret(form.get("password") ?? undefined, password))
          return c.redirect(FAILED.password, 303);
        openSession(c, { way: "password" });
        return c.redirect("/", 303);
      },
    );
  }

  routes.post("/auth/sign-out", (c) => {
    deleteCookie(c, SESSION_COOKIE, cookie);
    return c.redirect(WELCOME_PATH, 303);
  });

  return {
    routes,
    enter(c) {
      const session = sessions.read(getCookie(c, SESSION_COOKIE, prefix));
      if (session === undefined) return undefined;
      if (sessions.isRenewalDue(session)) openSession(c, session.person);
      c.set(PERSON, session.person);
      return session.person;
    },
  };
}
