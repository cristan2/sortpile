// Draws the logo's PNG files from its SVG files (SPEC §7.1): `node scripts/logo.ts`, after a change to either.
import { chromium } from "@playwright/test";
import { readFileSync, writeFileSync } from "node:fs";

const ASSETS = new URL("../packages/web/src/assets/", import.meta.url);
/** The tab's icon, for a browser that takes no SVG there. */
const TAB_SIZE = 32;
/** The icon of a page on a phone's home screen. */
const PHONE_SIZE = 180;
/** The empty edge around the logo on a phone's icon, whose corners the phone rounds. */
const PHONE_MARGIN = 26;

const browser = await chromium.launch();

async function draw(
  from: string,
  to: string,
  size: number,
  style: string,
): Promise<void> {
  const page = await browser.newPage({
    viewport: { width: size, height: size },
    colorScheme: "light",
  });
  const svg = readFileSync(new URL(from, ASSETS), "utf8");
  await page.setContent(
    `<!doctype html><style>body { margin: 0 } svg { display: block; box-sizing: border-box; width: 100vw; height: 100vh } ${style}</style>${svg}`,
  );
  writeFileSync(
    new URL(to, ASSETS),
    await page.screenshot({ omitBackground: true }),
  );
  await page.close();
}

await draw("logo.svg", "logo-tab.png", TAB_SIZE, "");
// One colour, as on every icon, on white: a phone shows a clear background as black.
await draw(
  "logo-large.svg",
  "logo-phone.png",
  PHONE_SIZE,
  `body { background: #fff } svg { padding: ${PHONE_MARGIN}px } svg * { fill: #0b57d0 }`,
);
await browser.close();
