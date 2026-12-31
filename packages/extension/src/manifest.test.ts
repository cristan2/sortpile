import { expect, it } from "vitest";
import { existsSync } from "node:fs";
import { ICON_COLORS, iconFiles, type IconForm } from "./iconFiles.ts";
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

it("has a file for each of its icons", () => {
  const files = [
    ...Object.values(manifestOf("firefox", "production", "0.1.0").icons),
    ...Object.keys(ICON_COLORS).flatMap((form) =>
      Object.values(iconFiles(form as IconForm)),
    ),
  ];
  for (const file of files)
    expect(existsSync(new URL(`../${file}`, import.meta.url)), file).toBe(true);
});
