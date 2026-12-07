import { describe, expect, it } from "vitest";
import { DEFAULT_PORT, portFrom } from "./config.ts";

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
