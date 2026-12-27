import { sourceKinds, sourceKindsOfLink, type Source } from "@sortpile/core";
import { describe, expect, it } from "vitest";
import { linkOfSource, safeHref } from "./links.ts";

describe("safeHref", () => {
  it("links only http and https URLs", () => {
    expect(safeHref("https://store.example/a")).toBe("https://store.example/a");
    expect(safeHref("HTTP://store.example")).toBe("HTTP://store.example");
    for (const url of [
      "javascript:alert(1)",
      " JavaScript:alert(1)",
      "data:text/html,<script>1</script>",
      "/relative",
      "",
    ])
      expect(safeHref(url)).toBeUndefined();
  });
});

describe("linkOfSource", () => {
  const config = {
    steamId: "76500000000000001",
    user: "ana",
    username: "ana",
    shelf: "already-read",
  };
  const of = (kind: Source["kind"]) => linkOfSource({ kind, config });

  it("gives a fetched Source a profile link that supports its own kind", () => {
    const fetched = sourceKinds.filter((kind) => of(kind) !== undefined);
    expect(fetched).toEqual([
      "steam-wishlist",
      "steam-library",
      "letterboxd-diary",
      "gog-wishlist",
      "gog-library",
      "openlibrary-shelf",
    ]);
    for (const kind of fetched)
      expect(sourceKindsOfLink(of(kind)!)).toContain(kind);
  });

  it("gives none for a Source with no profile in its config", () => {
    expect(
      linkOfSource({ kind: "steam-wishlist", config: {} }),
    ).toBeUndefined();
  });
});
