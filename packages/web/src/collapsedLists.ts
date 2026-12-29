// Which Lists are collapsed (SPEC §7.6): kept on this device in one `localStorage` key, a list of List ids,
// never in Settings, so no Backup or Export carries them and no undo touches them.
import type { DeviceStorage } from "./deviceStorage.ts";

export const COLLAPSED_LISTS_KEY = "sortpile.collapsedLists";

export const NO_COLLAPSED_LISTS: ReadonlySet<string> = new Set();

/** The ids with `id` in or out; the same set when it already was. */
export function withCollapsed(
  collapsed: ReadonlySet<string>,
  id: string,
  isCollapsed: boolean,
): ReadonlySet<string> {
  if (collapsed.has(id) === isCollapsed) return collapsed;
  const next = new Set(collapsed);
  if (isCollapsed) next.add(id);
  else next.delete(id);
  return next;
}

/** The stored ids: anything that isn't a list of strings reads as none. */
export function parseCollapsedLists(
  stored: string | null,
): ReadonlySet<string> {
  if (stored === null) return new Set();
  try {
    const parsed: unknown = JSON.parse(stored);
    if (!Array.isArray(parsed)) return new Set();
    return new Set(parsed.filter((id) => typeof id === "string"));
  } catch {
    return new Set();
  }
}

/** The ids without those of Lists that no longer `exist`; the same set if none goes. */
export function pruneCollapsedLists(
  collapsed: ReadonlySet<string>,
  exists: (id: string) => boolean,
): ReadonlySet<string> {
  if ([...collapsed].every(exists)) return collapsed;
  return new Set([...collapsed].filter(exists));
}

export function loadCollapsedLists(device: DeviceStorage): ReadonlySet<string> {
  try {
    return parseCollapsedLists(device.getItem(COLLAPSED_LISTS_KEY));
  } catch {
    return new Set();
  }
}

export function saveCollapsedLists(
  collapsed: ReadonlySet<string>,
  device: DeviceStorage,
): void {
  try {
    if (collapsed.size === 0) device.removeItem(COLLAPSED_LISTS_KEY);
    else device.setItem(COLLAPSED_LISTS_KEY, JSON.stringify([...collapsed]));
  } catch {
    // Storage is off or full: the Lists stay so until the reload.
  }
}
