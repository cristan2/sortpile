import { describe, expect, it } from "vitest";
import type { AccessSettings } from "../config.ts";
import { SESSION_MS, Sessions } from "./session.ts";

const STEAM = { way: "steam", steamId: "76561190000000001" } as const;
const PASSWORD = { way: "password" } as const;
const STEAM_ONLY: AccessSettings = {
  sessionSecret: "made-up-session-secret-of-40-characters!",
  origin: "https://sortpile.example",
  steamSignIn: true,
  blockedSteamIds: new Set(),
};
const SETTINGS: AccessSettings = {
  ...STEAM_ONLY,
  password: "made-up-password",
};
const NOW = 1_800_000_000_000;

const sessions = (settings: Partial<AccessSettings> = {}, now = NOW) =>
  new Sessions({ ...SETTINGS, ...settings }, () => now);

describe("Sessions", () => {
  it.each([STEAM, PASSWORD])("reads back the session of %o", (person) => {
    const value = sessions().open(person);
    expect(sessions().read(value)).toEqual({
      person,
      endsAt: NOW + SESSION_MS,
    });
  });

  it.each([STEAM, PASSWORD])("refuses any changed character, for %o", (p) => {
    const value = sessions().open(p);
    for (let i = 0; i < value.length; i++) {
      for (const other of ["0", "1", "A", "B", ".", "-"]) {
        if (value[i] === other) continue;
        const changed = value.slice(0, i) + other + value.slice(i + 1);
        expect(sessions().read(changed)).toBeUndefined();
      }
    }
  });

  it("refuses a value of another shape", () => {
    const steam = sessions().open(STEAM);
    const signature = steam.slice(steam.lastIndexOf("."));
    for (const value of [
      undefined,
      "",
      "password",
      `${steam} `,
      `${steam}\n`,
      `x${steam}`,
      steam.slice(0, -1),
      steam.slice(0, -signature.length),
      // A password session with a Steam session's signature.
      `password.${NOW + SESSION_MS}${signature}`,
    ])
      expect(sessions().read(value)).toBeUndefined();
  });

  it("ends when its time is up", () => {
    const value = sessions().open(STEAM);
    const at = (now: number) => sessions({}, now).read(value);
    expect(at(NOW + SESSION_MS - 1)).toBeDefined();
    expect(at(NOW + SESSION_MS)).toBeUndefined();
  });

  it("is due for renewal once less than half its time is left", () => {
    const session = sessions().read(sessions().open(STEAM));
    if (session === undefined) throw new Error("no session");
    const at = (now: number) => sessions({}, now).isRenewalDue(session);
    expect(at(NOW + SESSION_MS / 2)).toBe(false);
    expect(at(NOW + SESSION_MS / 2 + 1)).toBe(true);
  });

  it("ends every session with another session secret", () => {
    const other = sessions({ sessionSecret: "x".repeat(40) });
    for (const person of [STEAM, PASSWORD])
      expect(other.read(sessions().open(person))).toBeUndefined();
  });

  it("ends only the password's sessions with another password", () => {
    const other = sessions({ password: "another-password" });
    expect(other.read(sessions().open(PASSWORD))).toBeUndefined();
    expect(other.read(sessions().open(STEAM))).toBeDefined();
  });

  it("refuses the sessions of a way in that was turned off", () => {
    const withoutSteam = sessions({ steamSignIn: false });
    expect(withoutSteam.read(sessions().open(STEAM))).toBeUndefined();
    expect(withoutSteam.read(sessions().open(PASSWORD))).toBeDefined();
    const withoutPassword = new Sessions(STEAM_ONLY, () => NOW);
    expect(withoutPassword.read(sessions().open(PASSWORD))).toBeUndefined();
    expect(withoutPassword.read(sessions().open(STEAM))).toBeDefined();
  });

  it("refuses a steamID64 blocked after it signed in, and no other", () => {
    const blocking = (id: string) =>
      sessions({ blockedSteamIds: new Set([id]) }).read(sessions().open(STEAM));
    expect(blocking(STEAM.steamId)).toBeUndefined();
    expect(blocking("76561190000000002")).toBeDefined();
  });
});
