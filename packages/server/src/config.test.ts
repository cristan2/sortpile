import { describe, expect, it } from "vitest";
import {
  accessFrom,
  DEFAULT_PORT,
  MIN_SESSION_SECRET_LENGTH,
  portFrom,
} from "./config.ts";

describe("portFrom", () => {
  it("uses the default when PORT is unset, and PORT when it is set", () => {
    expect(portFrom({})).toBe(DEFAULT_PORT);
    expect(portFrom({ PORT: "3000" })).toBe(3000);
    expect(portFrom({ PORT: "65535" })).toBe(65535);
  });

  it.each(["", " ", "abc", "80a", "-1", "1.5", "0", "65536"])(
    "rejects PORT=%j",
    (value) => {
      expect(() => portFrom({ PORT: value })).toThrow("PORT must be");
    },
  );
});

describe("accessFrom", () => {
  const SECRET = "made-up-session-secret-of-40-characters!";
  const PRODUCTION = { NODE_ENV: "production" };
  const FULL = {
    SORTPILE_SESSION_SECRET: SECRET,
    SORTPILE_ORIGIN: "https://sortpile.example",
    SORTPILE_STEAM_SIGN_IN: "on",
    SORTPILE_PASSWORD: "made-up-password",
  };

  it("reads every setting, in production too", () => {
    const env = {
      ...FULL,
      SORTPILE_BLOCKED_STEAM_IDS: "76561190000000001, 76561190000000002,",
    };
    const access = {
      sessionSecret: SECRET,
      origin: "https://sortpile.example",
      steamSignIn: true,
      password: "made-up-password",
      blockedSteamIds: new Set(["76561190000000001", "76561190000000002"]),
    };
    expect(accessFrom(env)).toEqual(access);
    expect(accessFrom({ ...env, ...PRODUCTION })).toEqual(access);
  });

  it.each([undefined, "", "  "])(
    "is off outside production when the session secret is %j, and refuses to start in production",
    (value) => {
      const env = { SORTPILE_SESSION_SECRET: value };
      expect(accessFrom(env)).toBeUndefined();
      expect(() => accessFrom({ ...FULL, ...env, ...PRODUCTION })).toThrow(
        "SORTPILE_SESSION_SECRET must be set in production",
      );
    },
  );

  it("refuses a password without the session secret", () => {
    expect(() => accessFrom({ SORTPILE_PASSWORD: "made-up" })).toThrow(
      "SORTPILE_PASSWORD is set without SORTPILE_SESSION_SECRET",
    );
  });

  it("refuses a session secret that is too short", () => {
    const secret = "s".repeat(MIN_SESSION_SECRET_LENGTH);
    const env = { ...FULL, SORTPILE_SESSION_SECRET: secret };
    expect(accessFrom(env)).toMatchObject({ sessionSecret: secret });
    for (const short of [secret.slice(1), `${secret.slice(1)}  `])
      expect(() =>
        accessFrom({ ...FULL, SORTPILE_SESSION_SECRET: short }),
      ).toThrow("at least 32 characters");
  });

  it.each([
    undefined,
    "",
    "sortpile.example",
    "ftp://sortpile.example",
    "https://sortpile.example/app",
    "https://sortpile.example/?a",
    "https://someone@sortpile.example",
  ])("refuses SORTPILE_ORIGIN=%j", (value) => {
    for (const mode of [{}, PRODUCTION])
      expect(() =>
        accessFrom({ ...FULL, ...mode, SORTPILE_ORIGIN: value }),
      ).toThrow("SORTPILE_ORIGIN must be");
  });

  it("takes an origin with a port or a closing slash", () => {
    const origin = (value: string) =>
      accessFrom({ ...FULL, SORTPILE_ORIGIN: value })?.origin;
    expect(origin("http://localhost:8080")).toBe("http://localhost:8080");
    expect(origin("https://sortpile.example/")).toBe(
      "https://sortpile.example",
    );
  });

  it("refuses an http origin in production, as its cookies would not be Secure", () => {
    const env = { ...FULL, SORTPILE_ORIGIN: "http://sortpile.example" };
    expect(accessFrom(env)).toMatchObject({
      origin: "http://sortpile.example",
    });
    expect(() => accessFrom({ ...env, ...PRODUCTION })).toThrow(
      "SORTPILE_ORIGIN must be an https address in production",
    );
  });

  it("keeps Steam off unless the setting says on", () => {
    for (const value of [undefined, "", "off"])
      expect(
        accessFrom({ ...FULL, SORTPILE_STEAM_SIGN_IN: value }),
      ).toMatchObject({ steamSignIn: false });
  });

  it.each(["ON", "true", "1", " on"])(
    "refuses SORTPILE_STEAM_SIGN_IN=%j, with access control off too",
    (value) => {
      for (const env of [FULL, {}])
        expect(() =>
          accessFrom({ ...env, SORTPILE_STEAM_SIGN_IN: value }),
        ).toThrow('SORTPILE_STEAM_SIGN_IN must be "on" or "off"');
    },
  );

  it("takes either way in alone, and refuses to start with neither", () => {
    const steamOnly = accessFrom({ ...FULL, SORTPILE_PASSWORD: " " });
    expect(steamOnly).toMatchObject({ steamSignIn: true });
    expect(steamOnly).not.toHaveProperty("password");
    const neither = {
      ...FULL,
      SORTPILE_PASSWORD: "",
      SORTPILE_STEAM_SIGN_IN: "off",
    };
    for (const mode of [{}, PRODUCTION])
      expect(() => accessFrom({ ...neither, ...mode })).toThrow(
        "Nobody could sign in",
      );
  });

  it("refuses a blocked id that isn't a steamID64", () => {
    expect(() =>
      accessFrom({ ...FULL, SORTPILE_BLOCKED_STEAM_IDS: "7656119000000000" }),
    ).toThrow("SORTPILE_BLOCKED_STEAM_IDS must hold");
  });

  it("holds no value in any message", () => {
    const value = "a-value-nobody-may-see";
    const failing = [
      { SORTPILE_PASSWORD: value },
      { ...FULL, SORTPILE_SESSION_SECRET: value },
      { ...FULL, SORTPILE_ORIGIN: value },
      { ...FULL, SORTPILE_STEAM_SIGN_IN: value },
      { ...FULL, SORTPILE_BLOCKED_STEAM_IDS: value },
    ];
    for (const env of failing) {
      let message = "";
      try {
        accessFrom(env);
      } catch (error) {
        message = String(error);
      }
      expect(message).toContain("SORTPILE_");
      expect(message).not.toContain(value);
    }
  });
});
