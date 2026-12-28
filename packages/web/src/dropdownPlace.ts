/**
 * Where a dropdown opens: the suggestions of a List's add box (SPEC §7.4), the filters (§10.2) and the popup
 * that asks which List a Card goes to (§7.5). It is a popover, over everything, so that nothing it sits in can clip it.
 */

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

/**
 * The inline style that puts a popover beside `box`, in the part of the window that shows, which a
 * phone's keyboard makes smaller. It is as wide as `box`, or `width` px.
 */
export function dropdownStyle(box: HTMLElement, width?: number): string {
  const rect = box.getBoundingClientRect();
  const { clientHeight, clientWidth } = document.documentElement;
  const view = window.visualViewport;
  const top = view?.offsetTop ?? 0;
  const bottom = view === null ? clientHeight : top + view.height;
  const left = view?.offsetLeft ?? 0;
  const right = view === null ? clientWidth : left + view.width;
  const span = dropdownSpan(
    { left: rect.left, width: width ?? rect.width },
    { left, right },
  );
  const { side, maxHeight } = dropdownPlace(rect, { top, bottom });
  const edge =
    side === "below"
      ? `top: ${rect.bottom + DROPDOWN_GAP_PX}px`
      : `bottom: ${clientHeight - rect.top + DROPDOWN_GAP_PX}px`;
  return `${edge}; left: ${span.left}px; width: ${span.width}px; max-height: ${maxHeight}px`;
}

/** Calls `place` whenever something may have moved a dropdown's box. Returns what stops it. */
export function onBoxMoved(place: () => void): () => void {
  const view = window.visualViewport;
  window.addEventListener("resize", place);
  view?.addEventListener("resize", place);
  // A phone moves the part that shows when its keyboard opens, with no scroll of the window.
  view?.addEventListener("scroll", place);
  // The Board, a Column or the Piles scroll, not the window, so the event is caught on its way down.
  window.addEventListener("scroll", place, true);
  return () => {
    window.removeEventListener("resize", place);
    view?.removeEventListener("resize", place);
    view?.removeEventListener("scroll", place);
    window.removeEventListener("scroll", place, true);
  };
}
