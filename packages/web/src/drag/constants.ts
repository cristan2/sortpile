/** The drag module's tuning numbers (SPEC §8). */

/** §8.2: how far the pointer moves, with the button held, before a drag starts (default). */
export const DRAG_THRESHOLD_PX = 5;

/**
 * §8.11: on touch, a drag starts when a finger rests this long on something draggable, so that a swipe
 * still scrolls the Board and its Lists (default).
 */
export const TOUCH_HOLD_MS = 150;

/**
 * How far a resting finger may wander before it counts as moving: during the hold it is then a swipe, and
 * after it a drag rather than a slow tap (§8.11) (default).
 */
export const TOUCH_HOLD_TOLERANCE_PX = 10;

/** §8.11: a flick is judged by how the finger moved in this long before it let go (default). */
export const FLICK_WINDOW_MS = 80;

/** §8.11: the least average sideways speed over that time that makes a release a flick (default). */
export const FLICK_MIN_SPEED_PX_PER_MS = 0.5;

/** §8.11: how many times further sideways than up or down a flick goes (default). */
export const FLICK_SIDEWAYS_RATIO = 2;

/**
 * §8.11: how far sideways a finger must still go within `FLICK_WINDOW_MS` for auto-scroll to wait (default).
 * Less than `TOUCH_HOLD_TOLERANCE_PX`, so that the first moves of a flick, once past that, already hold it.
 */
export const FLICK_AUTO_SCROLL_WAIT_PX = 5;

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
