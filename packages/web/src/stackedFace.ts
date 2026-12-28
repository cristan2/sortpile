// The stacked face of a Card and a Pile row (SPEC §7.1): its parts under each other instead of side by
// side. A phone always has it; elsewhere a Column or the Piles panel has it while it is narrow. Whatever
// shows it has the class `stacked-face`, which the styles of the Cards and rows within follow.

/** A Column at most this wide, in pixels, stacks its Cards: a little over its minimum (default). */
export const COLUMN_STACKED_MAX_WIDTH = 240;
/** The Piles panel at most this wide, in pixels, stacks its rows: a little over its minimum (default). */
export const PILES_STACKED_MAX_WIDTH = 220;

/** Marks the Column, the panel or the drag's layer whose Cards or rows are stacked. */
export const STACKED_FACE_CLASS = "stacked-face";
