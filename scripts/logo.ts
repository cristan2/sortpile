// Draws the logo's PNG files from its SVG files (SPEC §7.1), and the extension's icons (SPEC §19.4.4):
// `node scripts/logo.ts`, after a change to any.
import { chromium } from "@playwright/test";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import {
  ICON_COLORS,
  ICON_SIZES,
  TOOLBAR_SIZES,
  iconFile,
  type IconForm,
} from "../packages/extension/src/iconFiles.ts";

const ASSETS = new URL("../packages/web/src/assets/", import.meta.url);
const EXTENSION = new URL("../packages/extension/", import.meta.url);
/** The largest size drawn from `logo.svg`, not `logo-large.svg`. */
const MAX_SMALL_SIZE = 32;
/** The tab's icon, for a browser that takes no SVG there. */
const TAB_SIZE = 32;
/** The icon of a page on a phone's home screen. */
const PHONE_SIZE = 180;
/** The empty edge around the logo on a phone's icon, whose corners the phone rounds. */
const PHONE_MARGIN = 26;

const browser = await chromium.launch();

async function draw(
  from: string,
  to: URL,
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
  writeFileSync(to, await page.screenshot({ omitBackground: true }));
  await page.close();
}

await draw("logo.svg", new URL("logo-tab.png", ASSETS), TAB_SIZE, "");
// One colour, as on every icon, on white: a phone shows a clear background as black.
await draw(
  "logo-large.svg",
  new URL("logo-phone.png", ASSETS),
  PHONE_SIZE,
  `body { background: #fff } svg { padding: ${PHONE_MARGIN}px } svg * { fill: #d23a22 }`,
);
mkdirSync(new URL("icons/", EXTENSION), { recursive: true });
for (const [form, color] of Object.entries(ICON_COLORS))
  for (const size of form === "resting" ? ICON_SIZES : TOOLBAR_SIZES)
    await draw(
      size <= MAX_SMALL_SIZE ? "logo.svg" : "logo-large.svg",
      new URL(iconFile(form as IconForm, size), EXTENSION),
      size,
      `svg g { fill: ${color} } svg > path { fill: ${color} }`,
    );
await browser.close();
