import { readFileSync } from "node:fs";
import { previewOfPage, type PageFacts } from "@sortpile/core";
import { Window } from "happy-dom";
import { afterEach, describe, expect, it, vi } from "vitest";
import { readPage } from "../../../server/src/providers/generic/page.ts";
import { readDom } from "./readDom.ts";

/** The pages the server's reader was recorded for. */
const FIXTURES = new URL(
  "../../../server/src/providers/generic/fixtures/",
  import.meta.url,
);
const LIMITS = { minImageSize: 200, maxImages: 2, loadWaitMs: 50 };

/** Reads `html` as the browser would run the reader in it: from its own text alone. */
function read(html: string, loadedAt = "https://shop.example/lamp") {
  const window = new Window({ url: "https://shop.example/lamp" });
  vi.stubGlobal("location", window.location);
  vi.spyOn(performance, "getEntriesByType").mockReturnValue([
    { name: loadedAt } as PerformanceEntry,
  ]);
  window.document.write(html);
  vi.stubGlobal("document", window.document);
  vi.stubGlobal("getSelection", () => window.getSelection());
  const readInPage = (0, eval)(`(${readDom.toString()})`) as typeof readDom;
  return { window, read: () => readInPage(LIMITS) };
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("readDom", () => {
  it.each([
    "emag-product.html",
    "gog-product.html",
    "humble-no-price.html",
    "no-title.html",
    "open-graph.html",
    "title-only.html",
  ])("reads what the server reads of %s", async (file) => {
    const html = readFileSync(new URL(file, FIXTURES), "utf8");
    const facts = await read(html).read();
    const inBrowser: PageFacts = { ...facts, meta: new Map(facts.meta) };
    const url = new URL("https://shop.example/lamp");
    expect(previewOfPage(inBrowser, url, 1)).toEqual(
      previewOfPage(readPage(html), url, 1),
    );
    expect(inBrowser.meta).toEqual(readPage(html).meta);
  });

  it("gives the page's large images, once each, and the selected text", async () => {
    const { window, read: readNow } = read(`
      <p>For the desk</p>
      <img src="/small.png"><img src="/wide.png"><img src="/a.png"><img src="/a.png">
      <img src="data:image/png;base64,AAAA"><img src="/b.png"><img src="/c.png">`);
    for (const image of window.document.querySelectorAll("img")) {
      const { src } = image;
      const [width, height] = src.endsWith("small.png")
        ? [199, 199]
        : src.endsWith("wide.png")
          ? [900, 90]
          : [200, 200];
      Object.defineProperties(image, {
        naturalWidth: { value: width },
        naturalHeight: { value: height },
      });
    }
    window
      .getSelection()!
      .selectAllChildren(window.document.querySelector("p")!);
    expect(await readNow()).toMatchObject({
      images: ["https://shop.example/a.png", "https://shop.example/b.png"],
      selection: "For the desk",
    });
  });

  it("reads only the title when the description is of the page before", async () => {
    const html = `<title>Desk</title><link rel="canonical" href="/chair">
      <meta property="og:title" content="Chair">`;
    const before = await read(html, "https://shop.example/chair").read();
    expect(before).toMatchObject({ title: "Desk", meta: [] });
    // A page whose canonical address was never its own, such as a variant's, is read whole.
    const variant = await read(html, "https://shop.example/lamp").read();
    expect(variant.meta).toEqual([["og:title", "Chair"]]);
  });

  it("waits for a page that is still arriving, but not for ever", async () => {
    const { window, read: readNow } = read("<title>Desk</title>");
    Object.defineProperty(window.document, "readyState", { value: "loading" });
    const reading = readNow();
    window.document.title = "Desk lamp";
    expect((await reading).title).toBe("Desk lamp");
  });
});
