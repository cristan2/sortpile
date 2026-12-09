import { describe, expect, it } from "vitest";
import { cssUrl } from "./background.ts";

describe("cssUrl", () => {
  it("quotes a plain URL", () => {
    expect(cssUrl("https://images.example/a.png")).toBe(
      'url("https://images.example/a.png")',
    );
  });

  it("escapes the characters that would end the value", () => {
    expect(cssUrl('https://x.example/a"b\\c).png')).toBe(
      'url("https://x.example/a\\"b\\\\c).png")',
    );
  });

  it("escapes line breaks as CSS hex escapes", () => {
    expect(cssUrl("a\nb\rc\fd")).toBe('url("a\\a b\\d c\\c d")');
  });
});
