import { readFileSync } from "node:fs";
import { CARD_COLOR_PRESETS, contrastRatio } from "@sortpile/core";
import { describe, expect, it } from "vitest";

/** WCAG AA for normal text (§14.4). */
const AA = 4.5;

const css = readFileSync(new URL("./app.css", import.meta.url), "utf8");

/** A colour token's light and dark values, read from `app.css`. */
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
