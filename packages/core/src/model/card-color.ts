// The Card colour, whose values a List, a Pile and a Board colour share (§7.7): a preset, stored by name,
// or a custom `#rrggbb`. The presets' values are the web app's theme tokens; `core` knows only their names
// and the contrast rule for a custom one.

/** The Card colour presets, in the picker's order. */
export const CARD_COLOR_PRESETS = [
  "gray",
  "red",
  "orange",
  "yellow",
  "green",
  "teal",
  "blue",
  "purple",
] as const;
export type CardColorPreset = (typeof CARD_COLOR_PRESETS)[number];

/** A custom Card colour: `#` and six lowercase hex digits, as `<input type="color">` gives it. */
export type CustomCardColor = `#${string}`;

/** A Card colour: a preset's name or a custom `#rrggbb`. */
export type CardColor = CardColorPreset | CustomCardColor;

/** WCAG AA's least contrast ratio for normal text (§14.4). */
export const WCAG_AA_CONTRAST = 4.5;

const CUSTOM_COLOR = /^#[0-9a-f]{6}$/;

export function isCardColorPreset(value: unknown): value is CardColorPreset {
  return CARD_COLOR_PRESETS.includes(value as CardColorPreset);
}

export function isCustomCardColor(value: unknown): value is CustomCardColor {
  return typeof value === "string" && CUSTOM_COLOR.test(value);
}

/** Whether a value is a Card colour: a known preset's name or a lowercase `#rrggbb`. */
export function isCardColor(value: unknown): value is CardColor {
  return isCardColorPreset(value) || isCustomCardColor(value);
}

/** The WCAG relative luminance of a `#rrggbb` colour, 0 for black to 1 for white. */
export function relativeLuminance(hex: string): number {
  const channel = (start: number): number => {
    const c = parseInt(hex.slice(start, start + 2), 16) / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * channel(1) + 0.7152 * channel(3) + 0.0722 * channel(5);
}

/** The WCAG contrast ratio of two `#rrggbb` colours, from 1 to 21. */
export function contrastRatio(a: string, b: string): number {
  const la = relativeLuminance(a);
  const lb = relativeLuminance(b);
  return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
}

/**
 * The text colour for a custom Card colour: black or white, whichever has the higher WCAG contrast
 * with it (black on a tie). No grey can be guaranteed to read on any colour, so it is one of the two.
 */
export function textColorOn(hex: CustomCardColor): "#000000" | "#ffffff" {
  return contrastRatio(hex, "#000000") >= contrastRatio(hex, "#ffffff")
    ? "#000000"
    : "#ffffff";
}
