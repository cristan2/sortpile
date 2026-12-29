// The widths of a Board's Columns (SPEC §7.1): kept on this device in one `localStorage` key, a map from
// Column id to width, never in Settings, so no Backup or Export carries them and no undo touches them.
import type { DeviceStorage } from "./deviceStorage.ts";

/** A Column's width in pixels (default), and its limits. */
export const COLUMN_WIDTH_DEFAULT = 338;
export const COLUMN_WIDTH_MIN = 220;
export const COLUMN_WIDTH_MAX = 800;
/** A Column's width on a phone, as a share of the default, so that more of the Board shows (default). */
export const COLUMN_WIDTH_PHONE_SCALE = 0.66;
export const COLUMN_WIDTH_PHONE_DEFAULT = Math.round(
  COLUMN_WIDTH_DEFAULT * COLUMN_WIDTH_PHONE_SCALE,
);

export const COLUMN_WIDTHS_KEY = "sortpile.columnWidths";

/** Column id → width in pixels; a Column with no entry has the default of the desktop or the phone. */
export type ColumnWidths = Readonly<Record<string, number>>;

/** A whole number of pixels within the limits, or the default for no number at all. */
export function clampColumnWidth(width: number): number {
  if (!Number.isFinite(width)) return COLUMN_WIDTH_DEFAULT;
  return Math.min(
    COLUMN_WIDTH_MAX,
    Math.max(COLUMN_WIDTH_MIN, Math.round(width)),
  );
}

/** The stored map: entries that aren't a Column id with a number are left out, widths are clamped. */
export function parseColumnWidths(stored: string | null): ColumnWidths {
  if (stored === null) return {};
  try {
    const parsed: unknown = JSON.parse(stored);
    if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed))
      return {};
    const widths: Record<string, number> = {};
    for (const [id, width] of Object.entries(parsed)) {
      if (typeof width === "number" && Number.isFinite(width))
        widths[id] = clampColumnWidth(width);
    }
    return widths;
  } catch {
    return {};
  }
}

/** The widths without the entries of Columns that no longer exist in any Board; the same map if none goes. */
export function pruneColumnWidths(
  widths: ColumnWidths,
  existing: ReadonlySet<string>,
): ColumnWidths {
  const ids = Object.keys(widths);
  if (ids.every((id) => existing.has(id))) return widths;
  return Object.fromEntries(
    Object.entries(widths).filter(([id]) => existing.has(id)),
  );
}

export function loadColumnWidths(device: DeviceStorage): ColumnWidths {
  try {
    return parseColumnWidths(device.getItem(COLUMN_WIDTHS_KEY));
  } catch {
    return {};
  }
}

export function saveColumnWidths(
  widths: ColumnWidths,
  device: DeviceStorage,
): void {
  try {
    if (Object.keys(widths).length === 0) device.removeItem(COLUMN_WIDTHS_KEY);
    else device.setItem(COLUMN_WIDTHS_KEY, JSON.stringify(widths));
  } catch {
    // Storage is off or full: the widths last until the reload.
  }
}
