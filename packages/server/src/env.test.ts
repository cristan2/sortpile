import { describe, expect, it } from "vitest";
import { hasKey, MissingKeyError, requireKey } from "./env.ts";

describe("env", () => {
  it("treats a missing or blank key as absent", () => {
    expect(hasKey("TMDB_TOKEN", {})).toBe(false);
    expect(hasKey("TMDB_TOKEN", { TMDB_TOKEN: "  " })).toBe(false);
    expect(hasKey("TMDB_TOKEN", { TMDB_TOKEN: "t" })).toBe(true);
  });

  it("requireKey names the key but never a value", () => {
    expect(requireKey("TMDB_TOKEN", { TMDB_TOKEN: "t" })).toBe("t");
    expect(() => requireKey("STEAM_API_KEY", {})).toThrow(MissingKeyError);
    expect(() => requireKey("STEAM_API_KEY", {})).toThrow(
      "STEAM_API_KEY is not set",
    );
  });
});
