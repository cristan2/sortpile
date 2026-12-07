import type { IndexedDbStorage } from "./indexedDb.ts";

/**
 * On first run, asks the browser to keep the data, and stores the answer for the About panel (§11.2).
 * A browser without the API, or one where it fails, counts as refusing.
 */
export async function requestPersistence(
  storage: Pick<IndexedDbStorage, "persisted" | "setPersisted">,
  manager: Pick<StorageManager, "persist"> | undefined = navigator.storage,
): Promise<boolean> {
  const known = await storage.persisted();
  if (known !== undefined) return known;
  let granted = false;
  try {
    granted = (await manager?.persist()) ?? false;
  } catch {
    // Counts as refused.
  }
  await storage.setPersisted(granted);
  return granted;
}
