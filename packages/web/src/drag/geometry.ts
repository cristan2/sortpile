/**
 * The drag module's pure logic (SPEC §8): hit-testing, insertion positions, the insertion line and
 * auto-scroll, on plain rectangles. No DOM here, so all of it is unit-tested.
 */

export interface Point {
  readonly x: number;
  readonly y: number;
}

/** A rectangle in viewport coordinates, like a `DOMRect`. */
export interface Box {
  readonly left: number;
  readonly top: number;
  readonly right: number;
  readonly bottom: number;
}

/** The direction a drop zone's entries run in: Cards stack vertically, Lists sit side by side. */
export type Axis = "vertical" | "horizontal";

export function contains(box: Box, point: Point): boolean {
  return (
    point.x >= box.left &&
    point.x <= box.right &&
    point.y >= box.top &&
    point.y <= box.bottom
  );
}

/**
 * The part of a box inside another: what of a zone shows through a scroller holding it. Empty (right of
 * left, or below top, reversed) when nothing does, and then it contains no point.
 */
export function clip(box: Box, by: Box): Box {
  return {
    left: Math.max(box.left, by.left),
    top: Math.max(box.top, by.top),
    right: Math.min(box.right, by.right),
    bottom: Math.min(box.bottom, by.bottom),
  };
}

/** Whether the pointer has moved far enough from where it went down to start a drag. */
export function pastThreshold(
  start: Point,
  point: Point,
  threshold: number,
): boolean {
  return Math.hypot(point.x - start.x, point.y - start.y) >= threshold;
}

const area = (box: Box): number =>
  (box.right - box.left) * (box.bottom - box.top);

/**
 * The innermost zone whose box contains the point: the smallest, since a zone either holds another (a
 * Board holds its Columns) or doesn't touch it, so order is free.
 */
export function zoneAt<Z extends { readonly box: Box }>(
  zones: readonly Z[],
  point: Point,
): Z | undefined {
  let found: Z | undefined;
  for (const zone of zones) {
    if (
      contains(zone.box, point) &&
      (found === undefined || area(zone.box) < area(found.box))
    )
      found = zone;
  }
  return found;
}

/**
 * The index of the leftmost box that shows whole across the width of `view` or, when none does, of the one
 * that shows most. Undefined when none shows at all. `boxes` run left to right.
 */
export function firstShown(
  boxes: readonly Box[],
  view: Box,
): number | undefined {
  let most: number | undefined;
  let widest = 0;
  for (const [index, box] of boxes.entries()) {
    const { left, right } = clip(box, view);
    const shown = right - left;
    // A scroll can stop at a fraction of a pixel.
    if (shown > 0 && shown > box.right - box.left - 1) return index;
    if (shown > widest) [most, widest] = [index, shown];
  }
  return most;
}

/** §8.5: the widest a side strip gets, as a share of its box's width, so the box's middle half always stays. */
export const MAX_SIDE_SHARE = 1 / 4;

/**
 * A box without a strip of `edge` along its left and right sides, at most `MAX_SIDE_SHARE` of its width
 * each. A point in a strip falls through to the zone around it (§8.5).
 */
export function withoutSides(box: Box, edge: number): Box {
  const strip = Math.min(edge, (box.right - box.left) * MAX_SIDE_SHARE);
  return { ...box, left: box.left + strip, right: box.right - strip };
}

/**
 * The gap the point falls into among a zone's entries, in display order: 0 is before the first entry and
 * `entries.length` after the last. The gap changes at each entry's midpoint.
 */
export function gapAt(
  entries: readonly Box[],
  point: Point,
  axis: Axis,
): number {
  const at = axis === "vertical" ? point.y : point.x;
  let gap = 0;
  for (const box of entries) {
    const middle =
      axis === "vertical"
        ? (box.top + box.bottom) / 2
        : (box.left + box.right) / 2;
    if (at < middle) break;
    gap += 1;
  }
  return gap;
}

/**
 * Where to draw the insertion line for a gap: a thin box across the zone's `container`, halfway
 * between the entries on either side, kept inside the container so it shows when the gap is scrolled out.
 */
export function indicatorBox(
  container: Box,
  entries: readonly Box[],
  gap: number,
  axis: Axis,
  thickness: number,
): Box {
  const before = entries[gap - 1];
  const after = entries[gap];
  const [start, end] =
    axis === "vertical"
      ? (["top", "bottom"] as const)
      : (["left", "right"] as const);
  let at: number;
  if (before !== undefined && after !== undefined)
    at = (before[end] + after[start]) / 2;
  else if (after !== undefined) at = after[start];
  else if (before !== undefined) at = before[end];
  else at = container[start];
  const half = thickness / 2;
  at = Math.min(Math.max(at, container[start] + half), container[end] - half);
  return axis === "vertical"
    ? {
        left: container.left,
        right: container.right,
        top: at - half,
        bottom: at + half,
      }
    : {
        left: at - half,
        right: at + half,
        top: container.top,
        bottom: container.bottom,
      };
}

/**
 * How far to scroll a scroller this frame: negative towards its start, positive towards its end, 0 when
 * the point isn't within `edge` of one of its edges along `axis`. The speed grows to `maxSpeed` at the edge.
 */
export function autoScrollStep(
  box: Box,
  point: Point,
  axis: Axis,
  edge: number,
  maxSpeed: number,
): number {
  if (!contains(box, point)) return 0;
  const [at, start, end] =
    axis === "vertical"
      ? [point.y, box.top, box.bottom]
      : [point.x, box.left, box.right];
  // A scroller narrower than two edges scrolls by whichever edge is nearer.
  const fromStart = at - start;
  const fromEnd = end - at;
  if (fromStart < edge && fromStart <= fromEnd)
    return -Math.ceil(maxSpeed * (1 - fromStart / edge));
  if (fromEnd < edge) return Math.ceil(maxSpeed * (1 - fromEnd / edge));
  return 0;
}
