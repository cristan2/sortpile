import { isCustomCardColor, textColorOn, type CardColor } from "@sortpile/core";

/**
 * The custom properties that a List's or a Pile's header is coloured with (SPEC §7.7), as a `style`:
 * `--list-bg` or `--pile-bg`, and on a custom colour `--list-fg` or `--pile-fg`, its black or white text.
 * `undefined` for no colour. Both take the List presets.
 */
export function colorStyle(
  of: "list" | "pile",
  color: CardColor | null,
): string | undefined {
  if (color === null) return undefined;
  return isCustomCardColor(color)
    ? `--${of}-bg:${color};--${of}-fg:${textColorOn(color)}`
    : `--${of}-bg:var(--color-list-${color})`;
}
