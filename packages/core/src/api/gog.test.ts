import { describe, expect, it } from "vitest";
import { gogUserOf } from "./gog.ts";

describe("gogUserOf", () => {
  it.each([
    ["gog-test-user", "gog-test-user"],
    ["  gog_test.user  ", "gog_test.user"],
    ["https://www.gog.com/u/gog-test-user", "gog-test-user"],
    ["https://www.gog.com/en/u/gog-test-user/games", "gog-test-user"],
    ["gog.com/u/gog-test-user/wishlist?page=2", "gog-test-user"],
  ])("reads %s as %s", (text, user) => {
    expect(gogUserOf(text)).toBe(user);
  });

  it.each(["", "   ", "two words", "a/b", "x".repeat(65), "%E0%A4%A"])(
    "refuses %j",
    (text) => {
      expect(gogUserOf(text)).toBeUndefined();
    },
  );
});
