// The extension's icon in all its forms (SPEC §19.4.4). `scripts/logo.ts` draws the files.

/**
 * The logo's colour in each form. At rest it is the app's own tomato, close to the red of a page that couldn't be
 * saved: the badge of that one (`icon.ts`) tells them apart.
 */
export const ICON_COLORS = {
  /** Nothing to say. */
  resting: "#e0452c",
  /** Pages wait. */
  waiting: "#f5b301",
  saved: "#2e9e4a",
  "already-there": "#8a8a8a",
  failed: "#d32f2f",
} as const;
export type IconForm = keyof typeof ICON_COLORS;

/** The sizes of the toolbar's icon, on screens of up to three times the usual density. */
export const TOOLBAR_SIZES = [16, 32, 48] as const;
/** Those, and the ones for the browser's list of extensions and its dialogs. */
export const ICON_SIZES = [...TOOLBAR_SIZES, 96, 128] as const;

export const iconFile = (form: IconForm, size: number) =>
  `icons/${form}-${size}.png`;

/** The files of a form by their size, as the browser asks for them. */
export const iconFiles = (
  form: IconForm,
  sizes: readonly number[] = TOOLBAR_SIZES,
): Record<number, string> =>
  Object.fromEntries(sizes.map((size) => [size, iconFile(form, size)]));
