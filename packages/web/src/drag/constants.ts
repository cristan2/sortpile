/** The drag module's tuning numbers (SPEC §8). */

/** §8.2: how far the pointer moves, with the button held, before a drag starts (default). */
export const DRAG_THRESHOLD_PX = 5;

/**
 * On touch, a drag starts when a finger rests this long on something draggable, so that a swipe still
 * scrolls the Board and its Lists (§1.6: touch works, unpolished).
 */
export const TOUCH_HOLD_MS = 300;

/** How far a resting finger may wander during the hold before it counts as a swipe. */
export const TOUCH_HOLD_TOLERANCE_PX = 10;

/** §8.6: how near an edge of a scroller the pointer must be to auto-scroll it (default). */
export const AUTO_SCROLL_EDGE_PX = 40;

/** The auto-scroll speed right at the edge, in pixels per frame; it falls to 0 at the edge's inner side. */
export const AUTO_SCROLL_MAX_SPEED_PX = 20;

/**
 * §8.5: how near a Column's left or right side a dragged List drops between Columns, as a Column of its own,
 * rather than into the Column above or below one of its Lists (default). At most a quarter of the Column.
 */
export const COLUMN_SIDE_EDGE_PX = 40;

/** How thick the insertion line is (§8.3). */
export const INDICATOR_THICKNESS_PX = 2;

/**
 * Where a drag never starts, so clicks and text selection in fields keep working (§8.2): fields, and
 * anything marked `data-no-drag`, such as an open menu inside a draggable header.
 */
export const NO_DRAG_SELECTOR =
  'input, textarea, select, [contenteditable=""], [contenteditable="true"], [data-no-drag]';
