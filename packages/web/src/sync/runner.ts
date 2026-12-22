import {
  fromBackup,
  NewerBackupError,
  toBackup,
  type State,
  type Storage,
  type SyncPosition,
  type SyncState,
} from "@sortpile/core";
import { sameData } from "./compare.ts";
import { decide } from "./decide.ts";
import type { RemoteFile } from "./remoteFile.ts";

/** How long after the last change it is uploaded (default), §17.2.2. */
export const UPLOAD_DELAY_MS = 5_000;
/** How long after the first change not yet uploaded it is uploaded at the latest (default), §17.2.2. */
export const UPLOAD_MAX_DELAY_MS = 60_000;
/** How long after a check a return to the tab makes another (default), §17.2.1. */
export const RETURN_CHECK_INTERVAL_MS = 30_000;
/** How often a download held back looks whether the user has finished (§17.2.5). */
export const HOLD_INTERVAL_MS = 1_000;
/** How many times one check starts over because something changed under it, before it waits a while. */
export const MAX_ATTEMPTS = 5;

/** Where Sync stands in this tab (§17.6). */
export type SyncStatus =
  | { readonly kind: "idle" }
  /** Changes wait to be uploaded, or a download waits for the user to finish what they are doing. */
  | { readonly kind: "waiting" }
  /** The user must choose which copy to keep (§17.5), and `later` says that they put it off. */
  | { readonly kind: "conflict"; readonly later: boolean }
  /** The synced copy was made by a newer version: the app must be loaded again (§17.2.6). */
  | { readonly kind: "newer-schema" }
  /** The last check failed. The next one tries again. */
  | { readonly kind: "failed"; readonly error: unknown };

/** The copy a user keeps in a conflict. */
export type Keep = "this-browser" | "synced-copy";

export interface Timers {
  set(callback: () => void, ms: number): unknown;
  clear(timer: unknown): void;
}

export interface SyncOptions {
  readonly remote: RemoteFile;
  readonly storage: Storage;
  /** Replaces the app's data with the synced copy's: `Session.takeSyncedCopy`. */
  readonly takeSyncedCopy: (state: State, sync: SyncState) => Promise<boolean>;
  /** Whether the user is doing something that replacing the data would lose (§17.2.5). */
  readonly isBusy: () => boolean;
  /** Saves the text of the copy the user didn't keep. The copy is replaced only once this resolves. */
  readonly saveBackup: (text: string) => void | Promise<void>;
  /** Tells the other tabs that a download has replaced the data. */
  readonly announceDownload: () => void;
  /** Runs `work` while no other tab of this browser runs its own. */
  readonly lock: (work: () => Promise<void>) => Promise<void>;
  readonly timers: Timers;
  readonly now: () => number;
  readonly onStatus?: (status: SyncStatus) => void;
}

/** A synced copy downloaded; its State is `null` when a newer version made it. */
interface Copy {
  readonly revision: string;
  readonly text: string;
  readonly state: State | null;
}

/** An upload not answered yet, or whose answer was lost: the synced copy may hold it. */
interface Attempt {
  readonly text: string;
  readonly changeCount: number;
  /** The revision this browser last synced with then. */
  readonly since: string | undefined;
}

/** Whether a check is over, or has to start again because something changed under it. */
type Outcome = "done" | "again";

/** Whether a browser has nothing of the user's yet, so that it takes a synced copy unasked (§17.1.3). */
function isFresh({ items, sources, boards }: State): boolean {
  return (
    Object.keys(items).length === 0 &&
    Object.keys(sources).length === 0 &&
    Object.keys(boards).length <= 1
  );
}

/**
 * Keeps this browser's data and the synced copy the same (§17.2). A check compares the two and uploads,
 * downloads or reports a conflict. Checks run one at a time across tabs.
 *
 * Nothing is replaced unseen, in either direction: an upload names the revision it replaces, and a
 * download names the change count it was decided on. When either has moved on, the check starts over.
 */
export class SyncRunner {
  readonly #options: SyncOptions;
  #status: SyncStatus = { kind: "idle" };
  #uploadTimer: unknown;
  #holdTimer: unknown;
  /** When the first change not yet uploaded was made. */
  #firstChangeAt: number | undefined;
  #lastCheckAt = -Infinity;
  /** The copy in conflict, or made by a newer version, so that each check needn't download it again. */
  #held: Copy | undefined;
  /** Whether the user has put the choice off, until they make it. */
  #later = false;
  #attempt: Attempt | undefined;
  #stopped = false;

  constructor(options: SyncOptions) {
    this.#options = options;
  }

  get status(): SyncStatus {
    return this.#status;
  }

  /** Runs a check. It never rejects: a failure becomes the status. */
  check(): Promise<void> {
    return this.#run();
  }

  /** The user has returned to the tab: runs a check, unless there was one lately. */
  async returned(): Promise<void> {
    if (this.#options.now() - this.#lastCheckAt < RETURN_CHECK_INTERVAL_MS)
      return;
    await this.#run();
  }

  /** The user leaves the tab: uploads at once what waits. */
  async leaving(): Promise<void> {
    if (this.#uploadTimer !== undefined) await this.#run();
  }

  /** A change was stored (§17.3): it is uploaded in a while (§17.2.2). */
  changed(): void {
    if (this.#stopped) return;
    const { timers, now } = this.#options;
    this.#firstChangeAt ??= now();
    const latest = this.#firstChangeAt + UPLOAD_MAX_DELAY_MS;
    if (this.#uploadTimer !== undefined) timers.clear(this.#uploadTimer);
    this.#uploadTimer = timers.set(
      () => void this.#run(),
      Math.max(0, Math.min(UPLOAD_DELAY_MS, latest - now())),
    );
    // A conflict or a newer version still shows. The check is due all the same: the user's choice may be
    // under way, or made in another tab, and otherwise the check costs one request and changes nothing.
    if (
      this.#status.kind !== "conflict" &&
      this.#status.kind !== "newer-schema"
    )
      this.#setStatus({ kind: "waiting" });
  }

  /**
   * Ends a conflict (§17.5): the copy not kept is saved, then replaced. When the synced copy is no
   * longer the one the user was asked about, a new conflict is reported instead.
   */
  keep(choice: Keep): Promise<void> {
    this.#later = false;
    return this.#run(choice);
  }

  /** The user puts the choice off. Nothing is uploaded or downloaded until they make it. */
  decideLater(): void {
    if (this.#status.kind !== "conflict") return;
    this.#later = true;
    this.#setStatus({ kind: "conflict", later: true });
  }

  /**
   * Ends Sync in this browser, once a check under way is over, and forgets the sync state: with it, a
   * file linked later that isn't this one could replace this browser's data unasked.
   */
  async stop(): Promise<void> {
    this.#stopped = true;
    this.#clearTimers();
    await this.#options.lock(() => this.#options.storage.setSyncState(null));
  }

  async #run(choice?: Keep): Promise<void> {
    if (this.#stopped) return;
    this.#clearTimers();
    this.#lastCheckAt = this.#options.now();
    try {
      await this.#options.lock(async () => {
        for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt++) {
          if (this.#stopped || (await this.#check(choice)) === "done") return;
        }
        this.changed();
      });
    } catch (error) {
      this.#setStatus({ kind: "failed", error });
    }
  }

  async #check(choice: Keep | undefined): Promise<Outcome> {
    const { remote, storage } = this.#options;
    const position = await storage.syncPosition();
    const revision = await remote.revision();
    if (revision === null) return this.#deleted(position, choice);
    switch (decide(position, revision)) {
      case "nothing":
        return this.#settled();
      case "upload":
        return this.#upload(revision);
      case "download":
        return this.#download(position, revision);
      case "conflict":
        return this.#conflict(position, revision, choice);
    }
  }

  /**
   * There is no synced copy: this browser's data becomes it. When the user has just chosen in a conflict
   * with a copy deleted since, their choice still holds, and so does saving the copy not kept (§17.5.1).
   */
  async #deleted(
    { changeCount }: SyncPosition,
    choice: Keep | undefined,
  ): Promise<Outcome> {
    const { storage, saveBackup } = this.#options;
    const held = this.#held;
    if (choice === undefined || held === undefined || held.state === null)
      return this.#upload(null);
    if (choice === "this-browser") {
      await saveBackup(held.text);
      return this.#upload(null);
    }
    const { state } = await storage.snapshot();
    await saveBackup(toBackup(state));
    // Refused when a change came after `changeCount` was read, so the one saved is the one replaced.
    await this.#take(held.state, { revision: held.revision, changeCount });
    // Taken, it is no longer held, and the next round uploads it.
    return "again";
  }

  async #upload(expected: string | null): Promise<Outcome> {
    const { remote, storage } = this.#options;
    const { state, changeCount, sync } = await storage.snapshot();
    const text = toBackup(state);
    this.#attempt = { text, changeCount, since: sync?.revision };
    const answer = await remote.upload(text, expected);
    if (answer === "changed") return "again";
    // The count uploaded, not the current one: an edit made meanwhile is still to be uploaded.
    await storage.setSyncState({ revision: answer.revision, changeCount });
    return this.#settled();
  }

  async #download(
    { changeCount }: SyncPosition,
    revision: string,
  ): Promise<Outcome> {
    // Asked before the download as well as after it, so that a long wait doesn't download every time.
    if (this.#options.isBusy()) return this.#hold();
    const copy = await this.#copy(revision);
    if (copy === undefined) return "again";
    if (copy.state === null) return this.#pauseForNewer(copy);
    if (this.#options.isBusy()) return this.#hold();
    return this.#take(copy.state, { revision: copy.revision, changeCount });
  }

  async #conflict(
    { sync }: SyncPosition,
    revision: string,
    choice: Keep | undefined,
  ): Promise<Outcome> {
    const { storage, saveBackup, isBusy } = this.#options;
    const asked = this.#held?.revision === revision;
    const copy = await this.#copy(revision);
    if (copy === undefined) return "again";
    if (copy.state === null) return this.#pauseForNewer(copy);
    const attempt = this.#attempt;
    if (attempt?.text === copy.text && attempt.since === sync?.revision) {
      // This tab's own upload, whose answer was lost. What was edited since is still to be uploaded.
      this.#attempt = undefined;
      await storage.setSyncState({
        revision: copy.revision,
        changeCount: attempt.changeCount,
      });
      return "again";
    }
    const { state, changeCount } = await storage.snapshot();
    const matched: SyncState = { revision: copy.revision, changeCount };
    if (sameData(state, copy.state)) {
      await storage.setSyncState(matched);
      return this.#settled();
    }
    if (sync === null && isFresh(state))
      return isBusy() ? this.#hold() : this.#take(copy.state, matched);
    if (choice === undefined || !asked) {
      this.#held = copy;
      this.#setStatus({ kind: "conflict", later: this.#later });
      return "done";
    }
    if (choice === "this-browser") {
      await saveBackup(copy.text);
      return this.#upload(copy.revision);
    }
    await saveBackup(toBackup(state));
    // Even while a dialog is open: the user has just asked for it there.
    return this.#take(copy.state, matched);
  }

  /** The synced copy, or `undefined` when it is gone. */
  async #copy(revision: string): Promise<Copy | undefined> {
    if (this.#held?.revision === revision) return this.#held;
    const file = await this.#options.remote.download();
    if (file === null) return undefined;
    try {
      return { ...file, state: fromBackup(file.text) };
    } catch (error) {
      if (error instanceof NewerBackupError) return { ...file, state: null };
      throw error;
    }
  }

  async #take(state: State, sync: SyncState): Promise<Outcome> {
    if (!(await this.#options.takeSyncedCopy(state, sync))) return "again";
    this.#options.announceDownload();
    return this.#settled();
  }

  #pauseForNewer(copy: Copy): Outcome {
    this.#held = copy;
    this.#setStatus({ kind: "newer-schema" });
    return "done";
  }

  /** Waits with a download until the user has finished what they are doing (§17.2.5). */
  #hold(): Outcome {
    const { timers, isBusy } = this.#options;
    const wait = () => {
      this.#holdTimer = timers.set(() => {
        if (isBusy()) wait();
        else void this.#run();
      }, HOLD_INTERVAL_MS);
    };
    if (this.#holdTimer !== undefined) timers.clear(this.#holdTimer);
    if (!this.#stopped) wait();
    this.#setStatus({ kind: "waiting" });
    return "done";
  }

  /** This browser and the synced copy match, but for the changes made since the check began. */
  #settled(): Outcome {
    this.#held = undefined;
    this.#later = false;
    this.#attempt = undefined;
    this.#setStatus({
      kind: this.#uploadTimer === undefined ? "idle" : "waiting",
    });
    return "done";
  }

  #clearTimers(): void {
    const { timers } = this.#options;
    if (this.#uploadTimer !== undefined) timers.clear(this.#uploadTimer);
    if (this.#holdTimer !== undefined) timers.clear(this.#holdTimer);
    this.#uploadTimer = undefined;
    this.#holdTimer = undefined;
    this.#firstChangeAt = undefined;
  }

  #setStatus(status: SyncStatus): void {
    this.#status = status;
    this.#options.onStatus?.(status);
  }
}
