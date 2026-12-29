import {
  contrastRatio,
  isCustomCardColor,
  type CardColor,
  type CustomCardColor,
} from "@sortpile/core";

/** The least contrast of a Pile mark with its Card, WCAG's for an icon (SPEC §5.6.4). */
export const MARK_CONTRAST = 3;

/**
 * The Card backgrounds a mark is hardest to see on: the darkest of the light theme's and the lightest of the
 * dark theme's. A test compares them with `theme.css`.
 */
export const HARDEST_BACKGROUND = {
  light: "#e9dff5",
  dark: "#3f3a1b",
} as const;

/** How far each try moves a custom colour towards black or white, of 1. */
const STEP = 0.05;

/** `color` moved towards black or white (0 or 255) by `share`. */
function moved(color: string, towards: 0 | 255, share: number): string {
  const channels = [1, 3, 5].map((start) => {
    const channel = parseInt(color.slice(start, start + 2), 16);
    return Math.round(channel + (towards - channel) * share)
      .toString(16)
      .padStart(2, "0");
  });
  return `#${channels.join("")}`;
}

/** The nearest shade of `color` that shows on `background`. */
function readable(
  color: CustomCardColor,
  background: string,
  towards: 0 | 255,
): string {
  for (let share = 0; share < 1; share += STEP) {
    const shade = moved(color, towards, share);
    if (contrastRatio(shade, background) >= MARK_CONTRAST) return shade;
  }
  return moved(color, towards, 1);
}

/**
 * The CSS colour of a Pile's marks (SPEC §5.6.4): a stronger shade of its Pile colour, which is a pale
 * background. A custom colour is moved towards black in the light theme and white in the dark one until it
 * shows. Undefined for a Pile without a colour.
 */
export function markColor(color: CardColor | null): string | undefined {
  if (color === null) return undefined;
  if (!isCustomCardColor(color)) return `var(--color-mark-${color})`;
  const { light, dark } = HARDEST_BACKGROUND;
  return `light-dark(${readable(color, light, 0)}, ${readable(color, dark, 255)})`;
}
