import { MediaQuery } from "svelte/reactivity";

// The phone layout (SPEC §7.1). `App`, and a Share link's page, write `phone.current` to `data-phone` on <html>, so styles and
// code follow this one definition of a phone.

/** A window at most this wide is a phone's, held upright (default). */
export const PHONE_MAX_WIDTH_PX = 640;
/** So is a touch screen at most this tall: a phone on its side, wider than some tablets (default). */
export const PHONE_MAX_HEIGHT_PX = 500;

/** Whether the screen is a phone's: live, so turning the phone or resizing the window changes it. */
export const phone = new MediaQuery(
  `(max-width: ${PHONE_MAX_WIDTH_PX}px), (pointer: coarse) and (max-height: ${PHONE_MAX_HEIGHT_PX}px)`,
);
