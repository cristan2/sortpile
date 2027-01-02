import type { Storage } from "@sortpile/core";
import { createContext } from "svelte";
import { reasonOf } from "../errors.ts";
import { downloadBackup } from "../files.ts";
import { startSync, type SyncedStore } from "./browser.ts";
import { DropboxFile } from "./dropbox/dropboxFile.ts";
import { RefusedTokenError, type FetchFn } from "./dropbox/http.ts";
import {
  forgetLink,
  LINK_KEY,
  readLink,
  refuseLink,
  saveLink,
} from "./dropbox/link.ts";
import {
  beginSignIn,
  exchangeCode,
  revoke,
  type takeReturn,
  type Tokens,
} from "./dropbox/signIn.ts";
import type { Keep, SyncRunner, SyncStatus } from "./runner.ts";

/** How long the automatic refreshes wait at startup for the first check (default), §17.2.4. */
export const STARTUP_WAIT_MS = 5_000;

/** A message about Sync, shown once in the app until dismissed. */
export interface SyncNotice {
  readonly message: string;
  /** Whether it offers to link to Dropbox (again). */
  readonly offersLink: boolean;
}

const IDLE: SyncStatus = { kind: "idle" };

/**
 * Sync as the app shows it (§17): turning it on and off in every tab of this browser, its status, and the
 * choice in a conflict. The rules are the runner's. While Sync is off nothing here makes a request.
 */
export class Sync {
  /** Whether this browser is linked to Dropbox; `refused` when Dropbox no longer takes its token. */
  link: "none" | "linked" | "refused" = $state("none");
  status: SyncStatus = $state.raw(IDLE);
  syncedAt: number | undefined = $state();
  /** Whether a sync that the user asked for runs. */
  syncing = $state(false);
  notice: SyncNotice | null = $state.raw(null);

  readonly #store: SyncedStore;
  readonly #storage: Storage;
  readonly #fetch: FetchFn;
  #channel: BroadcastChannel | undefined;
  #runner: SyncRunner | undefined;
  /** The token the runner uses. */
  #refreshToken: string | undefined;
  /** Ends the runner's listeners. */
  #listening = new AbortController();

  constructor(
    store: SyncedStore,
    storage: Storage,
    fetchFn: FetchFn = (...args) => fetch(...args),
  ) {
    this.#store = store;
    this.#storage = storage;
    this.#fetch = fetchFn;
  }

  /**
   * Runs once, after the Board has rendered. Ends a sign-in that the page `returned` from, then syncs if
   * this browser is linked. Resolves when the first check is over, and never rejects.
   */
  async start(
    channel: BroadcastChannel,
    returned: ReturnType<typeof takeReturn>,
  ): Promise<void> {
    this.#channel = channel;
    // `storage` events come from other tabs only. A `null` key means that all of it was cleared.
    window.addEventListener("storage", ({ key }) => {
      if (key === LINK_KEY || key === null) void this.#followLink();
    });
    let tokens: Tokens | undefined;
    if (returned === "failed") this.#linkFailed("");
    else if (typeof returned === "object") {
      try {
        tokens = await exchangeCode(returned, this.#fetch);
        saveLink(tokens.refreshToken);
      } catch (error) {
        this.#linkFailed(reasonOf(error));
      }
    }
    await this.#followLink(tokens?.accessToken);
  }

  /** Resolves once no synced copy waits for the user to finish what they are doing (§17.2.5). */
  async holdOver(): Promise<void> {
    await this.#runner?.holdOver();
  }

  /** Leaves for Dropbox, where the user links this browser (§17.1.1). */
  async turnOn(): Promise<void> {
    try {
      const address = await beginSignIn(location.origin, sessionStorage);
      // Storage works in order, so this waits for the writes before it: leaving could cut them off.
      await this.#storage.syncPosition();
      location.assign(address);
    } catch (error) {
      this.#linkFailed(reasonOf(error));
    }
  }

  /** "Stop syncing" (§17.1.4), in every tab. The data here and the synced copy both stay. */
  async turnOff(): Promise<void> {
    const link = readLink();
    const runner = this.#runner;
    // First, so that no tab begins another check.
    forgetLink();
    this.#endRunner();
    this.link = "none";
    this.notice = null;
    const [forgotten, revoked] = await Promise.allSettled([
      runner === undefined ? this.#storage.setSyncState(null) : runner.stop(),
      link.kind === "linked"
        ? revoke(link.refreshToken, this.#fetch)
        : undefined,
    ]);
    if (forgotten.status === "rejected")
      console.error("sortpile could not forget what it synced with.");
    if (revoked.status === "rejected")
      this.notice = {
        message: `Sync is off in this browser, but Dropbox could not be told${reasonOf(revoked.reason)}. You can disconnect sortpile in your Dropbox settings, under connected apps.`,
        offersLink: false,
      };
  }

  /**
   * "Sync now" (§17.2.1). One runs at a time. Resolves when it is over, its outcome being the
   * status, or to `false` when this call ran none or Sync ended meanwhile.
   */
  async syncNow(): Promise<boolean> {
    const runner = this.#runner;
    if (runner === undefined || this.syncing) return false;
    this.syncing = true;
    await runner.checkNow();
    // Sync has ended meanwhile, and perhaps begun again with a sync of its own.
    if (this.#runner !== runner) return false;
    this.syncing = false;
    return true;
  }

  /** Ends a conflict with the user's choice (§17.5). Resolves when it is carried out, or has failed. */
  async keep(choice: Keep): Promise<void> {
    await this.#runner?.keep(choice);
  }

  decideLater(): void {
    this.#runner?.decideLater();
  }

  decideNow(): void {
    this.#runner?.decideNow();
  }

  dismissNotice(): void {
    this.notice = null;
  }

  #linkFailed(reason: string): void {
    this.notice = {
      message: `Sync could not be turned on${reason}. Your boards have not changed.`,
      offersLink: true,
    };
  }

  /** Does what the stored link says, which another tab may have changed: starts, restarts or ends Sync. */
  async #followLink(accessToken?: string): Promise<void> {
    const link = readLink();
    if (link.kind === "linked" && link.refreshToken === this.#refreshToken)
      return;
    this.#runner?.halt();
    this.#endRunner();
    this.link = link.kind;
    if (link.kind !== "linked" || this.#channel === undefined) return;
    this.notice = null;
    const { refreshToken } = link;
    this.#refreshToken = refreshToken;
    const runner = startSync({
      store: this.#store,
      storage: this.#storage,
      remote: new DropboxFile(refreshToken, this.#fetch, accessToken),
      channel: this.#channel,
      signal: this.#listening.signal,
      saveBackup: downloadBackup,
      isLinked: () => {
        const now = readLink();
        return now.kind === "linked" && now.refreshToken === refreshToken;
      },
      onStatus: (status) => this.#follow(status, refreshToken),
    });
    this.#runner = runner;
    await runner.check();
  }

  #follow(status: SyncStatus, refreshToken: string): void {
    if (refreshToken !== this.#refreshToken) return;
    if (status.kind === "failed" && status.error instanceof RefusedTokenError) {
      refuseLink(refreshToken);
      this.#runner?.halt();
      this.#endRunner();
      this.link = "refused";
      this.notice = {
        message:
          "Sync has stopped, because Dropbox no longer lets sortpile in. Your boards are still here.",
        offersLink: true,
      };
      return;
    }
    this.status = status;
    this.syncedAt = this.#runner?.syncedAt;
  }

  #endRunner(): void {
    this.#listening.abort();
    this.#listening = new AbortController();
    this.#runner = undefined;
    this.#refreshToken = undefined;
    this.status = IDLE;
    this.syncedAt = undefined;
    this.syncing = false;
  }
}

/** `App` provides it, as it does the store. */
export const [getSync, setSync] = createContext<Sync>();
