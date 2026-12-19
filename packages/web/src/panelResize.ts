// The resizing of a side panel by the separator on its inner edge (§7.1, §16.3.2), shared by the Piles
// panel and the Inspector.

/** What an arrow key moves the edge by, and what it does with Shift, in pixels (default). */
export const RESIZE_KEY_STEP = 16;
export const RESIZE_KEY_STEP_LARGE = 64;

/** Follows the pointer, which a pointer capture keeps, from a press on the separator until release. */
export function dragEdge(
  event: PointerEvent,
  onmove: (clientX: number) => void,
): void {
  if (event.button !== 0) return;
  event.preventDefault();
  const handle = event.currentTarget as HTMLElement;
  handle.setPointerCapture(event.pointerId);
  const move = (e: PointerEvent) => onmove(e.clientX);
  const stop = () => {
    handle.removeEventListener("pointermove", move);
    handle.removeEventListener("pointerup", stop);
    handle.removeEventListener("pointercancel", stop);
  };
  handle.addEventListener("pointermove", move);
  handle.addEventListener("pointerup", stop);
  handle.addEventListener("pointercancel", stop);
}

/**
 * The width a key asks for, not yet clamped: an arrow moves the edge, `widens` being the arrow that
 * makes the panel wider, and Home and End jump to the limits. Undefined for any other key.
 */
export function keyedWidth(
  event: KeyboardEvent,
  width: number,
  limits: { readonly min: number; readonly max: number },
  widens: "ArrowLeft" | "ArrowRight",
): number | undefined {
  const step = event.shiftKey ? RESIZE_KEY_STEP_LARGE : RESIZE_KEY_STEP;
  const narrows = widens === "ArrowLeft" ? "ArrowRight" : "ArrowLeft";
  const to: Record<string, number | undefined> = {
    [widens]: width + step,
    [narrows]: width - step,
    Home: limits.min,
    End: limits.max,
  };
  const next = to[event.key];
  if (next !== undefined) event.preventDefault();
  return next;
}
