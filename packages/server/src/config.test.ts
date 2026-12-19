import { describe, expect, it } from "vitest";
import { DEFAULT_PORT, passwordFrom, portFrom } from "./config.ts";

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

describe("passwordFrom", () => {
  it("gives SORTPILE_PASSWORD when it is set, in production too", () => {
    const env = { SORTPILE_PASSWORD: "made-up" };
    expect(passwordFrom(env)).toBe("made-up");
    expect(passwordFrom({ ...env, NODE_ENV: "production" })).toBe("made-up");
  });

  it.each([undefined, "", "  "])(
    "asks for none when it is %j outside production",
    (value) => {
      expect(passwordFrom({ SORTPILE_PASSWORD: value })).toBeUndefined();
    },
  );

  it.each([undefined, "", "  "])(
    "refuses to start in production when it is %j",
    (value) => {
      expect(() =>
        passwordFrom({ SORTPILE_PASSWORD: value, NODE_ENV: "production" }),
      ).toThrow("SORTPILE_PASSWORD must be set");
    },
  );
});
