import { AUTO_SCROLL_EDGE_PX, AUTO_SCROLL_MAX_SPEED_PX } from "./constants.ts";
import { autoScrollStep, type Axis, type Box, type Point } from "./geometry.ts";

/** An element that scrolls during a drag (§8.6), with its box as last measured. */
export interface MeasuredScroller {
  readonly node: HTMLElement;
  readonly axis: Axis;
  box: Box;
}

/**
 * The scrollers a drag may scroll: those holding the entries of a zone that accepts what is dragged. So a
 * Card's drag scrolls the Board and the Lists, but a List's drag only the Board, and a Board row's drag
 * in the menu neither. `holds` says whether a scroller holds a container (or is it).
 */
export function scrollersFor<S, C>(
  scrollers: readonly S[],
  containers: readonly C[],
  holds: (scroller: S, container: C) => boolean,
): S[] {
  return scrollers.filter((scroller) =>
    containers.some((container) => holds(scroller, container)),
  );
}

/** Scrolls each scroller the pointer is near an edge of by this frame's step. Returns whether any moved. */
export function autoScroll(
  scrollers: readonly MeasuredScroller[],
  point: Point,
): boolean {
  let moved = false;
  for (const { node, axis, box } of scrollers) {
    const step = autoScrollStep(
      box,
      point,
      axis,
      AUTO_SCROLL_EDGE_PX,
      AUTO_SCROLL_MAX_SPEED_PX,
    );
    if (step === 0) continue;
    const vertical = axis === "vertical";
    const before = vertical ? node.scrollTop : node.scrollLeft;
    if (vertical) node.scrollTop = before + step;
    else node.scrollLeft = before + step;
    if ((vertical ? node.scrollTop : node.scrollLeft) !== before) moved = true;
  }
  return moved;
}
