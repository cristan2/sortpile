import { describe, expect, it } from "vitest";
import { createIdGenerator, ID_LENGTH, sequentialIds } from "./ids.ts";
import { metadataUrl, parseLines } from "./item.ts";
import type { Item } from "./types.ts";

describe("parseLines", () => {
  it("makes one Item per line, trimmed, skipping blank lines", () => {
    expect(parseLines("  Hades \n\n\t\nOuter Wilds\r\n  \r\nCeleste")).toEqual([
      { text: "Hades" },
      { text: "Outer Wilds" },
      { text: "Celeste" },
    ]);
  });

  it("detects http:// and https:// URLs, in any case", () => {
    expect(
      parseLines(
        "https://store.steampowered.com/app/1145360/\n  http://example.com/x\nHTTPS://A.B\nftp://x.y\nsee https://x.y",
      ),
    ).toEqual([
      { targetUrl: "https://store.steampowered.com/app/1145360/" },
      { targetUrl: "http://example.com/x" },
      { targetUrl: "HTTPS://A.B" },
      { text: "ftp://x.y" },
      { text: "see https://x.y" },
    ]);
  });

  it("returns nothing for blank text", () => {
    expect(parseLines(" \n \n")).toEqual([]);
  });
});

describe("metadataUrl", () => {
  const base = {
    id: "i",
    createdAt: 0,
    updatedAt: 0,
    providerTags: [],
    userTags: [],
    origins: [],
    inMyPile: true,
  };
  const target = "https://store.steampowered.com/app/1/";
  const catalogEntry = {
    catalog: "igdb" as const,
    id: "7",
    url: "https://www.igdb.com/games/x",
  };

  it("follows metadataMode", () => {
    const item = (fields: Partial<Item>): Item =>
      ({
        ...base,
        targetUrl: target,
        metadataMode: "target",
        ...fields,
      }) as Item;
    expect(metadataUrl(item({}))).toBe(target);
    expect(metadataUrl(item({ metadataMode: "catalog", catalogEntry }))).toBe(
      catalogEntry.url,
    );
    expect(metadataUrl(item({ metadataMode: "catalog" }))).toBe(target);
    expect(
      metadataUrl(
        item({ metadataMode: "custom", customMetadataUrl: "https://x.y/" }),
      ),
    ).toBe("https://x.y/");
  });

  it("is undefined for a Plain-text Item", () => {
    expect(
      metadataUrl({ ...base, text: "Hades", metadataMode: "target" }),
    ).toBeUndefined();
  });
});

describe("ids", () => {
  it("generates nanoid-style ids from random bytes", () => {
    let seed = 0;
    const next = createIdGenerator((n) =>
      Uint8Array.from({ length: n }, () => (seed = (seed * 31 + 7) % 256)),
    );
    const a = next();
    const b = next();
    expect(a).toMatch(new RegExp(`^[A-Za-z0-9_-]{${ID_LENGTH}}$`));
    expect(a).not.toBe(b);
  });

  it("generates sequential ids for tests", () => {
    const next = sequentialIds("x");
    expect([next(), next()]).toEqual(["x1", "x2"]);
  });
});
