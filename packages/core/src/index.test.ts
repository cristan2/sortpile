import { describe, expect, it } from "vitest";
import { version } from "./index.ts";

describe("core", () => {
  it("exports its version", () => {
    expect(version).toBe("0.0.0");
  });
});
