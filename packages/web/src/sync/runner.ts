import {
  copyIdOf,
  currentSchema,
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
  /** Makes the id of a new synced copy. */
  readonly newCopyId: () => string;
  /** Whether this browser is still linked as when the runner was made: another tab may have ended Sync. */
  readonly isLinked: () => boolean;
  readonly onStatus?: (status: SyncStatus) => void;
}

/** A synced copy downloaded; its State is `null` when a newer version made it. */
interface Copy {
  readonly revision: string;
  readonly text: string;
  readonly copyId: string | null;
  readonly state: State | null;
}

/** An upload not answered yet, or whose answer was lost: the synced copy may hold it. */
interface Attempt {
  readonly text: string;
  readonly copyId: string;
  readonly changeCount: number;
  /** The revision this browser last synced with then. */
  readonly since: string | undefined;
}

/** Whether a check is over, or has to start again because something changed under it. */
type Outcome = "done" | "again";

/** Whether a browser has nothing of the user's yet, so that it takes a synced copy unasked (§17.1.3). */
function isFresh({ items, sources, piles, boards }: State): boolean {
  return (
    Object.keys(items).length === 0 &&
    Object.keys(sources).length === 0 &&
    Object.keys(piles).length === 0 &&
    Object.keys(boards).length <= 1
  );
}

/**
 * Keeps this browser's data and the synced copy the same (§17.2). A check compares the two and uploads,
 * downloads or reports a conflict. Checks run one at a time across tabs.
 *
 * Nothing is replaced unseen, in either direction: an upload names the revision it replaces, and a
 * download names the change count it was decided on. When either has moved on, the check starts over.
 *
 * Each new synced copy has an id of its own. After one is deleted, any browser may make the next, from
 * data however old, so a copy with another id than the one this browser last synced with is a conflict.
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
  /** Run once no download is held back. Undefined while none is. */
  #afterHold: (() => void)[] | undefined;
  #syncedAt: number | undefined;
  #stopped = false;

  constructor(options: SyncOptions) {
    this.#options = options;
  }

  get status(): SyncStatus {
    return this.#status;
  }

  /** When this browser last synced (§17.6), once the first check has read it. */
  get syncedAt(): number | undefined {
    return this.#syncedAt;
  }

  /** Runs a check. It never rejects: a failure becomes the status. */
  check(): Promise<void> {
    return this.#run();
  }

  /** The user asks for a check (§17.6). A choice they put off is asked again if it is still to be made. */
  checkNow(): Promise<void> {
    this.#later = false;
    return this.#run();
  }

  /** Resolves once no download is held back (§17.2.5): at once when none is. */
  async holdOver(): Promise<void> {
    const waiting = this.#afterHold;
    if (waiting !== undefined)
      await new Promise<void>((resolve) => waiting.push(resolve));
  }

  #endHold(): void {
    const waiting = this.#afterHold ?? [];
    this.#afterHold = undefined;
    for (const resolve of waiting) resolve();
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

  /**
   * The user puts the choice off. Nothing is uploaded or downloaded until they make it, unless the synced
   * copy is deleted, which leaves nothing to choose.
   */
  decideLater(): void {
    if (this.#status.kind !== "conflict") return;
    this.#later = true;
    this.#setStatus({ kind: "conflict", later: true });
  }

  /** The user wants to choose after all. */
  decideNow(): void {
    if (this.#status.kind !== "conflict") return;
    this.#later = false;
    this.#setStatus({ kind: "conflict", later: false });
  }

  /** Ends Sync in this tab only, after another has ended it for the browser. No status follows. */
  halt(): void {
    this.#stopped = true;
    this.#clearTimers();
    this.#endHold();
  }

  /**
   * Ends Sync in this browser, and forgets the sync state once a check under way is over. That check
   * neither uploads nor replaces anything any more, but for a request already sent.
   */
  async stop(): Promise<void> {
    this.halt();
    await this.#options.lock(() => this.#options.storage.setSyncState(null));
  }

  async #run(choice?: Keep): Promise<void> {
    if (this.#stopped) return;
    this.#clearTimers();
    this.#lastCheckAt = this.#options.now();
    try {
      await this.#options.lock(async () => {
        for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt++) {
          if (this.#hasEnded() || (await this.#check(choice)) === "done")
            return;
        }
        this.changed();
      });
    } catch (error) {
      this.#setStatus({ kind: "failed", error });
    }
    // Held back no longer, unless this check did so again.
    if (this.#holdTimer === undefined) this.#endHold();
  }

  /** Whether Sync has ended, here or in another tab. Asked again after each wait, before data moves. */
  #hasEnded(): boolean {
    if (!this.#options.isLinked()) this.halt();
    return this.#stopped;
  }

  async #check(choice: Keep | undefined): Promise<Outcome> {
    const { remote, storage } = this.#options;
    const position = await storage.syncPosition();
    if (this.#syncedAt !== position.sync?.syncedAt) {
      this.#syncedAt = position.sync?.syncedAt;
      // Shown now: the answer may take long, or never come (§17.6).
      this.#setStatus(this.#status);
    }
    const revision = await remote.revision();
    if (revision === null) return this.#deleted(position, choice);
    switch (decide(position, revision)) {
      case "nothing":
        return this.#matched({ ...position.sync!, revision });
      case "upload":
        return this.#upload(revision, position.sync!.copyId);
      case "download":
        return this.#download(position, revision, choice);
      case "conflict": {
        const copy = await this.#copy(revision);
        return copy === undefined
          ? "again"
          : this.#conflict(position, copy, choice);
      }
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
    await this.#take(held.state, this.#syncStateOf(held, changeCount));
    // Taken, it is no longer held, and the next round uploads it.
    return "again";
  }

  /**
   * Uploads what is stored in place of `expected`, whose id it keeps. A new synced copy gets a new id, and
   * so does one that had none.
   */
  async #upload(
    expected: string | null,
    replacedId: string | null = null,
  ): Promise<Outcome> {
    const { remote, storage } = this.#options;
    const { state, changeCount, sync } = await storage.snapshot();
    const copyId = replacedId ?? this.#options.newCopyId();
    const text = toBackup(state, currentSchema, copyId);
    if (this.#hasEnded()) return "done";
    this.#attempt = { text, copyId, changeCount, since: sync?.revision };
    const answer = await remote.upload(text, expected);
    if (answer === "changed") return "again";
    // The count uploaded, not the current one: an edit made meanwhile is still to be uploaded.
    const { revision } = answer;
    return this.#matched(this.#syncStateOf({ revision, copyId }, changeCount));
  }

  async #download(
    position: SyncPosition,
    revision: string,
    choice: Keep | undefined,
  ): Promise<Outcome> {
    // Asked before the download as well as after it, so that a long wait doesn't download every time. Not
    // for a copy held already: the open dialog may be the one that asks about it.
    if (this.#held?.revision !== revision && this.#options.isBusy())
      return this.#hold();
    const copy = await this.#copy(revision);
    if (copy === undefined) return "again";
    if (copy.state === null) return this.#pauseForNewer(copy);
    if (copy.copyId === null || copy.copyId !== position.sync?.copyId)
      return this.#conflict(position, copy, choice);
    if (this.#options.isBusy()) return this.#hold();
    return this.#take(
      copy.state,
      this.#syncStateOf(copy, position.changeCount),
    );
  }

  async #conflict(
    { sync }: SyncPosition,
    copy: Copy,
    choice: Keep | undefined,
  ): Promise<Outcome> {
    const { storage, saveBackup, isBusy } = this.#options;
    const asked = this.#held?.revision === copy.revision;
    if (copy.state === null) return this.#pauseForNewer(copy);
    const attempt = this.#attempt;
    if (attempt?.text === copy.text && attempt.since === sync?.revision) {
      // This tab's own upload, whose answer was lost. What was edited since is still to be uploaded.
      this.#attempt = undefined;
      await storage.setSyncState(this.#syncStateOf(copy, attempt.changeCount));
      return "again";
    }
    const { state, changeCount } = await storage.snapshot();
    const matched = this.#syncStateOf(copy, changeCount);
    if (sameData(state, copy.state)) return this.#matched(matched);
    if (sync === null && isFresh(state))
      return isBusy() ? this.#hold() : this.#take(copy.state, matched);
    if (choice === undefined || !asked) {
      this.#held = copy;
      this.#setStatus({ kind: "conflict", later: this.#later });
      return "done";
    }
    if (choice === "this-browser") {
      await saveBackup(copy.text);
      return this.#upload(copy.revision, copy.copyId);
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
      const state = fromBackup(file.text);
      return { ...file, copyId: copyIdOf(file.text), state };
    } catch (error) {
      if (error instanceof NewerBackupError)
        return { ...file, copyId: null, state: null };
      throw error;
    }
  }

  async #take(state: State, sync: SyncState): Promise<Outcome> {
    if (this.#hasEnded()) return "done";
    if (!(await this.#options.takeSyncedCopy(state, sync))) return "again";
    this.#options.announceDownload();
    this.#syncedAt = sync.syncedAt;
    return this.#settled();
  }

  #syncStateOf(
    { revision, copyId }: Pick<Copy, "revision" | "copyId">,
    changeCount: number,
  ): SyncState {
    return { revision, copyId, changeCount, syncedAt: this.#options.now() };
  }

  /** Stores that this browser's data at `sync.changeCount` is the synced copy's. */
  async #matched(sync: SyncState): Promise<Outcome> {
    const syncedAt = this.#options.now();
    await this.#options.storage.setSyncState({ ...sync, syncedAt });
    this.#syncedAt = syncedAt;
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
    if (!this.#stopped) {
      this.#afterHold ??= [];
      wait();
    }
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
    if (this.#stopped) return;
    this.#status = status;
    this.#options.onStatus?.(status);
  }
}
