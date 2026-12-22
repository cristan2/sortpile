import type { State, Storage, SyncState } from "@sortpile/core";
import type { RemoteFile } from "./remoteFile.ts";
import { SyncRunner, type SyncStatus } from "./runner.ts";

/** Sync in a real page: its lock, its messages between tabs, and the events that start a check. */

/** Names both the lock that one tab syncs under and the channel the tabs talk on. */
export const SYNC_NAME = "sortpile-sync";

/** What Sync needs of the app's store. */
export interface SyncedStore {
  takeSyncedCopy(state: State, sync: SyncState): Promise<boolean>;
  reload(): Promise<void>;
  /** Runs `listener` after every change that Sync uploads (§17.3). */
  onCountedChange(listener: () => void): void;
}

/** Fields that hold text, so not the likes of a checkbox. */
const TEXT_FIELDS =
  'textarea, select, input:not([type="checkbox"], [type="radio"], [type="button"], [type="submit"]), [contenteditable=""], [contenteditable="true"]';

/** Whether a drag, a dialog or a text field is active: replacing the data would lose it (§17.2.5). */
export function isUserBusy(
  page: Pick<Document, "activeElement" | "documentElement" | "querySelector">,
): boolean {
  return (
    // The drag controller sets it for as long as a drag lasts.
    page.documentElement.classList.contains("dragging") ||
    page.querySelector("dialog[open]") !== null ||
    page.activeElement?.matches(TEXT_FIELDS) === true
  );
}

/**
 * Loads the data again whenever another tab has replaced it with the synced copy (§17.2.5). Every tab
 * listens, with Sync on or not, since Sync may have been turned on in another. One channel per tab: a
 * second one would hear this tab's own downloads.
 */
export function openSyncChannel(
  store: Pick<SyncedStore, "reload">,
): BroadcastChannel {
  const channel = new BroadcastChannel(SYNC_NAME);
  channel.addEventListener("message", () => {
    store.reload().catch((error: unknown) => {
      console.error("sortpile could not load its data again.", error);
    });
  });
  return channel;
}

export interface StartSyncOptions {
  readonly store: SyncedStore;
  readonly storage: Storage;
  readonly remote: RemoteFile;
  readonly channel: BroadcastChannel;
  readonly saveBackup: (text: string) => void | Promise<void>;
  readonly isLinked: () => boolean;
  readonly onStatus?: (status: SyncStatus) => void;
  readonly page?: Document;
  /** Ends the listening, when Sync ends before the page does. */
  readonly signal?: AbortSignal;
}

/**
 * Starts Sync with a remote file: changes and coming back to or leaving the tab reach the runner. The
 * caller runs the first `check`, so that it can wait for it (§17.2.4).
 */
export function startSync({
  store,
  storage,
  remote,
  channel,
  saveBackup,
  isLinked,
  onStatus = () => {},
  page = document,
  signal,
}: StartSyncOptions): SyncRunner {
  const runner = new SyncRunner({
    remote,
    storage,
    takeSyncedCopy: (state, sync) => store.takeSyncedCopy(state, sync),
    isBusy: () => isUserBusy(page),
    saveBackup,
    announceDownload: () => channel.postMessage(null),
    lock: async (work) => {
      await navigator.locks.request(SYNC_NAME, work);
    },
    timers: {
      set: (callback, ms) => setTimeout(callback, ms),
      clear: (timer) =>
        clearTimeout(timer as ReturnType<typeof setTimeout> | undefined),
    },
    now: () => Date.now(),
    newCopyId: () => crypto.randomUUID(),
    isLinked,
    onStatus,
  });
  store.onCountedChange(() => runner.changed());
  page.addEventListener(
    "visibilitychange",
    () => {
      void (page.visibilityState === "hidden"
        ? runner.leaving()
        : runner.returned());
    },
    signal && { signal },
  );
  return runner;
}
