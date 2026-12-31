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
const LIMITS = { minSize: 200, maxCount: 2 };

/** Reads `html` as the browser would run the reader in it: from its own text alone. */
function read(html: string) {
  const window = new Window({ url: "https://shop.example/lamp" });
  window.document.write(html);
  vi.stubGlobal("document", window.document);
  vi.stubGlobal("getSelection", () => window.getSelection());
  const readInPage = (0, eval)(`(${readDom.toString()})`) as typeof readDom;
  return { window, read: () => readInPage(LIMITS) };
}

afterEach(() => vi.unstubAllGlobals());

describe("readDom", () => {
  it.each([
    "emag-product.html",
    "gog-product.html",
    "humble-no-price.html",
    "no-title.html",
    "open-graph.html",
    "title-only.html",
  ])("reads what the server reads of %s", (file) => {
    const html = readFileSync(new URL(file, FIXTURES), "utf8");
    const facts = read(html).read();
    const inBrowser: PageFacts = { ...facts, meta: new Map(facts.meta) };
    const url = new URL("https://shop.example/lamp");
    expect(previewOfPage(inBrowser, url, 1)).toEqual(
      previewOfPage(readPage(html), url, 1),
    );
    expect(inBrowser.meta).toEqual(readPage(html).meta);
  });

  it("gives the page's large images, once each, and the selected text", () => {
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
    expect(readNow()).toMatchObject({
      images: ["https://shop.example/a.png", "https://shop.example/b.png"],
      selection: "For the desk",
    });
  });
});
