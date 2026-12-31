import { expect, it } from "vitest";
import { manifestOf, TARGETS } from "./manifest.ts";

it("asks for the page clicked on and sortpile's own address, and no other site", () => {
  for (const target of TARGETS) {
    const manifest = manifestOf(target, "production", "0.1.0");
    expect(manifest.permissions).toEqual([
      "activeTab",
      "contextMenus",
      "scripting",
      "storage",
    ]);
    expect(manifest.host_permissions).toEqual(["https://sortpile.fly.dev/*"]);
    expect(manifest.content_scripts[0]!.matches).toEqual(
      manifest.host_permissions,
    );
    expect(JSON.stringify(manifest)).not.toMatch(/localhost|127\.0\.0\.1/);
  }
});
