/** Where what only this device keeps of how things show goes, such as the collapsed Lists (SPEC §7.6). */
export type DeviceStorage = Pick<
  globalThis.Storage,
  "getItem" | "setItem" | "removeItem"
>;

/**
 * The browser's `localStorage`, looked up on each use: reading the property itself throws where the storage is
 * off, which each caller handles.
 */
export const browserDeviceStorage: DeviceStorage = {
  getItem: (key) => localStorage.getItem(key),
  setItem: (key, value) => localStorage.setItem(key, value),
  removeItem: (key) => localStorage.removeItem(key),
};

/** A storage that lasts as long as the page, for a Share link's view, which leaves the visitor's own alone (§13.4). */
export function memoryDeviceStorage(): DeviceStorage {
  const values = new Map<string, string>();
  return {
    getItem: (key) => values.get(key) ?? null,
    setItem: (key, value) => void values.set(key, value),
    removeItem: (key) => void values.delete(key),
  };
}
