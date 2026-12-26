/** Where the dropdown of a List's add box opens (SPEC §7.4): over everything, so a List can't clip it. */

/** The most a dropdown takes of the window's height, in px, where there is room for it (default). */
export const DROPDOWN_MAX_HEIGHT_PX = 320;
/** Between the dropdown and its box, and the window's edge, in px (default). */
export const DROPDOWN_GAP_PX = 2;

export interface DropdownPlace {
  readonly side: "below" | "above";
  readonly maxHeight: number;
}

/**
 * Below its box when it fits there at its full height, or when there is no more room above; otherwise
 * above it. `box` and `view`, the part of the window that shows, are in the same coordinates.
 */
export function dropdownPlace(
  box: { readonly top: number; readonly bottom: number },
  view: { readonly top: number; readonly bottom: number },
): DropdownPlace {
  const below = view.bottom - box.bottom - 2 * DROPDOWN_GAP_PX;
  const above = box.top - view.top - 2 * DROPDOWN_GAP_PX;
  const side =
    below >= DROPDOWN_MAX_HEIGHT_PX || below >= above ? "below" : "above";
  const room = side === "below" ? below : above;
  return {
    side,
    maxHeight: Math.max(0, Math.min(room, DROPDOWN_MAX_HEIGHT_PX)),
  };
}

/**
 * As wide as its box and in line with it, but moved sideways to show whole when the box is partly out of
 * the window, as a List half scrolled out of the Board is.
 */
export function dropdownSpan(
  box: { readonly left: number; readonly width: number },
  view: { readonly left: number; readonly right: number },
): { readonly left: number; readonly width: number } {
  const first = view.left + DROPDOWN_GAP_PX;
  const last = view.right - DROPDOWN_GAP_PX;
  const width = Math.min(box.width, last - first);
  return { left: Math.max(first, Math.min(box.left, last - width)), width };
}
