// The Inspector's width (SPEC §16.3.2): kept in its own `localStorage` key, never in Settings, so no
// Backup carries it.

/** The Inspector's width in pixels (default), and its limits. */
export const INSPECTOR_WIDTH_DEFAULT = 400;
export const INSPECTOR_WIDTH_MIN = 280;
export const INSPECTOR_WIDTH_MAX = 800;

export const INSPECTOR_WIDTH_KEY = "sortpile.inspectorWidth";

/** A whole number of pixels within the limits, or the default for no number at all. */
export function clampInspectorWidth(width: number): number {
  if (!Number.isFinite(width)) return INSPECTOR_WIDTH_DEFAULT;
  return Math.min(
    INSPECTOR_WIDTH_MAX,
    Math.max(INSPECTOR_WIDTH_MIN, Math.round(width)),
  );
}

export function loadInspectorWidth(): number {
  try {
    const stored = localStorage.getItem(INSPECTOR_WIDTH_KEY);
    return stored === null
      ? INSPECTOR_WIDTH_DEFAULT
      : clampInspectorWidth(Number.parseFloat(stored));
  } catch {
    return INSPECTOR_WIDTH_DEFAULT;
  }
}

export function saveInspectorWidth(width: number): void {
  try {
    localStorage.setItem(INSPECTOR_WIDTH_KEY, String(width));
  } catch {
    // Storage is off or full: the width lasts until the reload.
  }
}
