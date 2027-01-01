import { readFileSync } from "node:fs";
import {
  CARD_COLOR_PRESETS,
  contrastRatio,
  WCAG_AA_CONTRAST as AA,
} from "@sortpile/core";
import { describe, expect, it } from "vitest";
import { HARDEST_BACKGROUND, MARK_CONTRAST, markColor } from "./markColor.ts";

const css = readFileSync(new URL("./theme.css", import.meta.url), "utf8");

/** A colour token's light and dark values, read from `theme.css`. */
function token(name: string): { light: string; dark: string } {
  const match = new RegExp(
    `--${name}:\\s*light-dark\\((#[0-9a-f]{6}),\\s*(#[0-9a-f]{6})\\)`,
  ).exec(css);
  if (match === null) throw new Error(`No light-dark() token --${name}.`);
  return { light: match[1]!, dark: match[2]! };
}

/**
 * The colours a Card's text takes on a preset: the text, the muted text, and the link, danger and
 * success colours of its title, "no preview" and discount.
 */
const textTokens = [
  "color-text",
  "color-text-muted",
  "color-accent",
  "color-danger",
  "color-success",
];

describe("Card colour presets (§7.7)", () => {
  describe.each(CARD_COLOR_PRESETS)("%s", (preset) => {
    const background = token(`color-card-${preset}`);
    it.each(textTokens)("--%s meets AA on it in both themes", (name) => {
      const text = token(name);
      expect(
        contrastRatio(text.light, background.light),
      ).toBeGreaterThanOrEqual(AA);
      expect(contrastRatio(text.dark, background.dark)).toBeGreaterThanOrEqual(
        AA,
      );
    });
  });
});

describe("A Pile's old last refresh (§7.2)", () => {
  // Also on a coloured Pile: the line is under the header row, which alone takes the Pile colour.
  it.each(["color-refresh-old", "color-refresh-very-old"])(
    "--%s meets AA on the panel's surface in both themes",
    (name) => {
      const text = token(name);
      const surface = token("color-surface");
      expect(contrastRatio(text.light, surface.light)).toBeGreaterThanOrEqual(
        AA,
      );
      expect(contrastRatio(text.dark, surface.dark)).toBeGreaterThanOrEqual(AA);
    },
  );
});

/** How bright a List's preset is beside the Card's, per channel (§7.7). */
const LIST_BRIGHTNESS = 0.9;

describe("List colour presets (§7.7)", () => {
  const channels = (hex: string) =>
    [1, 3, 5].map((start) => parseInt(hex.slice(start, start + 2), 16));

  describe.each(CARD_COLOR_PRESETS)("%s", (preset) => {
    const list = token(`color-list-${preset}`);
    const card = token(`color-card-${preset}`);
    const text = token("color-text");
    it.each(["light", "dark"] as const)(
      "is 10%% darker than the Card's, and the text meets AA on it, in the %s theme",
      (theme) => {
        expect(channels(list[theme])).toEqual(
          channels(card[theme]).map((c) => Math.round(c * LIST_BRIGHTNESS)),
        );
        expect(contrastRatio(text[theme], list[theme])).toBeGreaterThanOrEqual(
          AA,
        );
      },
    );
    it.each(["light", "dark"] as const)(
      "the muted text, such as a Pile's counts, meets AA on it in the %s theme",
      (theme) => {
        expect(
          contrastRatio(token("color-text-muted")[theme], list[theme]),
        ).toBeGreaterThanOrEqual(AA);
      },
    );
  });
});

describe("A Card that shows its List's preset, in Simple view (§7.7)", () => {
  // The muted text is checked on every List preset above.
  describe.each(CARD_COLOR_PRESETS)("%s", (preset) => {
    const list = token(`color-list-${preset}`);
    it.each(["color-accent-on-list", "color-danger-on-list"])(
      "--%s meets AA on it in both themes",
      (name) => {
        const text = token(name);
        expect(contrastRatio(text.light, list.light)).toBeGreaterThanOrEqual(
          AA,
        );
        expect(contrastRatio(text.dark, list.dark)).toBeGreaterThanOrEqual(AA);
      },
    );
  });
});

describe("Pile marks (§5.6.4)", () => {
  const themes = ["light", "dark"] as const;
  /** What a mark can be on: a plain Card, a found or focused one, and each Card colour preset. */
  const backgrounds = [
    "color-surface",
    "color-found-bg",
    ...CARD_COLOR_PRESETS.map((preset) => `color-card-${preset}`),
  ].map(token);

  it.each([
    "color-text-muted",
    ...CARD_COLOR_PRESETS.map((preset) => `color-mark-${preset}`),
  ])("--%s shows on every Card colour in both themes", (name) => {
    for (const theme of themes)
      for (const background of backgrounds)
        expect(
          contrastRatio(token(name)[theme], background[theme]),
        ).toBeGreaterThanOrEqual(MARK_CONTRAST);
  });

  it.each(["#ffffff", "#000000", "#ffff00", "#0000ff", "#808080"] as const)(
    "a Pile's custom colour %s gets a shade that shows on every Card colour",
    (color) => {
      const [light, dark] = markColor(color)!.match(/#[0-9a-f]{6}/g)!;
      for (const background of backgrounds) {
        expect(contrastRatio(light!, background.light)).toBeGreaterThanOrEqual(
          MARK_CONTRAST,
        );
        expect(contrastRatio(dark!, background.dark)).toBeGreaterThanOrEqual(
          MARK_CONTRAST,
        );
      }
    },
  );

  it("a custom colour that shows already stays as it is", () => {
    expect(markColor("#0000ff")).toMatch(/^light-dark\(#0000ff, /);
  });

  it("the hardest backgrounds are those of the theme", () => {
    // The nearest to black in the light theme, and to white in the dark one.
    for (const [theme, end] of [
      ["light", "#000000"],
      ["dark", "#ffffff"],
    ] as const)
      expect(contrastRatio(HARDEST_BACKGROUND[theme], end)).toBe(
        Math.min(
          ...backgrounds.map((background) =>
            contrastRatio(background[theme], end),
          ),
        ),
      );
  });
});

describe("the small logo (§7.1)", () => {
  const { light, dark } = token("color-logo");

  it("has the same two shades in the app and in the browser's tab", () => {
    const svg = readFileSync(
      new URL("./assets/logo.svg", import.meta.url),
      "utf8",
    );
    expect(svg.match(/fill: #[0-9a-f]{6}/g)).toEqual([
      `fill: ${light}`,
      `fill: ${dark}`,
    ]);
  });

  it("shows in both themes on the app's surface", () => {
    const surface = token("color-surface");
    expect(contrastRatio(light, surface.light)).toBeGreaterThanOrEqual(
      MARK_CONTRAST,
    );
    expect(contrastRatio(dark, surface.dark)).toBeGreaterThanOrEqual(
      MARK_CONTRAST,
    );
  });
});
