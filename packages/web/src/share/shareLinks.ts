import {
  makeSharedCopy,
  type Id,
  type ShareChoices,
  type ShareLifetime,
  type State,
  type Storage,
} from "@sortpile/core";
import { createContext } from "svelte";
import { createSubscriber } from "svelte/reactivity";
import type { DeviceStorage } from "../deviceStorage.ts";
import { deleteShare, postShare } from "./client.ts";
import { encryptCopy, newDeleteToken } from "./encryption.ts";
import {
  loadShareLinks,
  saveShareLinks,
  SHARE_LINKS_KEY,
  type RememberedLink,
} from "./rememberedLinks.ts";

const MS_PER_HOUR = 3_600_000;

/** Names the lock under which one tab of the browser at a time deletes links. */
const DELETION_LOCK = "sortpile-share-links";

/** Runs `work` while no other tab runs its own. */
const inOneTab = async (work: () => Promise<void>): Promise<void> => {
  await navigator.locks.request(DELETION_LOCK, work);
};

/**
 * The Share links this browser made (SPEC §13.5): it makes, lists and deletes them. Reactive: a view that
 * reads them re-renders when they change, in another tab too. It reads the device's storage each time rather
 * than keep a copy, so that no tab writes back a link another has deleted.
 */
export class ShareLinks {
  readonly #storage: Pick<Storage, "snapshot">;
  readonly #device: DeviceStorage;
  readonly #fetch: typeof fetch;
  readonly #now: () => number;
  /** The links that the device's storage didn't take, as they are now: they last as long as the page. */
  #unsaved: readonly RememberedLink[] = [];
  /** The links dropped that the device's storage couldn't be told of, so that they don't come back from it. */
  #dropped: ReadonlySet<string> = new Set();
  /** The Boards stored in this browser that this tab doesn't have yet, as another tab has just made them. */
  readonly #inOtherTabs = new Set<Id>();
  /** Counts the replacements of all data that `follow` has been told of. */
  #replacements = 0;
  /** Whether the last try to delete the links of a Board that went has failed. */
  #deletionFailed = false;
  #changed: () => void = () => {};
  readonly #track = createSubscriber((update) => {
    this.#changed = update;
    // These events come from other tabs only. A `null` key means that all of it was cleared.
    const onstorage = ({ key }: StorageEvent) => {
      if (key === SHARE_LINKS_KEY || key === null) update();
    };
    window.addEventListener("storage", onstorage);
    return () => {
      this.#changed = () => {};
      window.removeEventListener("storage", onstorage);
    };
  });

  constructor(
    storage: Pick<Storage, "snapshot">,
    device: DeviceStorage,
    fetchFn: typeof fetch = (...args) => fetch(...args),
    now: () => number = () => Date.now(),
  ) {
    this.#storage = storage;
    this.#device = device;
    this.#fetch = fetchFn;
    this.#now = now;
  }

  #all(): readonly RememberedLink[] {
    this.#track();
    const unsaved = new Set(this.#unsaved.map(({ id }) => id));
    return [
      ...loadShareLinks(this.#device).filter(
        ({ id }) => !unsaved.has(id) && !this.#dropped.has(id),
      ),
      ...this.#unsaved,
    ];
  }

  /** Changes the links, and drops those that have ended. */
  #edit(
    change: (links: readonly RememberedLink[]) => readonly RememberedLink[],
  ): void {
    const links = change(this.#all()).filter(
      ({ expiresAt }) => expiresAt > this.#now(),
    );
    if (saveShareLinks(links, this.#device)) {
      this.#unsaved = [];
      this.#dropped = new Set();
    } else {
      const stored = loadShareLinks(this.#device);
      const same = new Set(stored.map((link) => JSON.stringify(link)));
      this.#unsaved = links.filter((link) => !same.has(JSON.stringify(link)));
      const left = new Set(links.map(({ id }) => id));
      this.#dropped = new Set(
        stored.map(({ id }) => id).filter((id) => !left.has(id)),
      );
    }
    this.#changed();
  }

  /** Whether the links outlast the page: not when the browser's storage is off or full. */
  get kept(): boolean {
    this.#track();
    return this.#unsaved.length === 0;
  }

  /** How many links of Boards that went still work, as the server couldn't be told; 0 while it is being told. */
  get undeleted(): number {
    const marked = this.#marked();
    return this.#deletionFailed ? marked.length : 0;
  }

  #marked(): readonly RememberedLink[] {
    return this.#all().filter(
      ({ deleting, expiresAt }) => deleting && expiresAt > this.#now(),
    );
  }

  /** A Board's links that still work, newest first. */
  of(boardId: Id): readonly RememberedLink[] {
    return this.#all()
      .filter(
        (link) =>
          link.boardId === boardId &&
          link.deleting === undefined &&
          link.expiresAt > this.#now(),
      )
      .sort((a, b) => b.createdAt - a.createdAt);
  }

  /**
   * Makes a link to a copy of a Board as it is in `state`. Rejects as `postShare` does, and also with a
   * `ShareTooLargeError` before anything is sent.
   */
  async make(
    state: State,
    boardId: Id,
    choices: ShareChoices,
    lifetimeHours: ShareLifetime,
  ): Promise<RememberedLink> {
    const { encryptedCopy, key } = await encryptCopy(
      makeSharedCopy(state, boardId, choices),
    );
    const { token, hash } = await newDeleteToken();
    // Its end is reckoned on this browser's clock, which its age is measured on: the server's may differ.
    const createdAt = this.#now();
    const { id } = await postShare(
      { encryptedCopy, lifetimeHours, deleteTokenHash: hash },
      this.#fetch,
    );
    const link: RememberedLink = {
      id,
      key,
      deleteToken: token,
      boardId,
      createdAt,
      expiresAt: createdAt + lifetimeHours * MS_PER_HOUR,
    };
    this.#edit((links) => [...links, link]);
    return link;
  }

  /** Deletes a link and forgets it. When it can't, it rejects with a `ShareError` and keeps the link. */
  async delete(link: RememberedLink): Promise<void> {
    await deleteShare(link, this.#fetch);
    this.#edit((links) => links.filter(({ id }) => id !== link.id));
  }

  /**
   * Drops the links that have ended, and tries again to delete those whose Board went while the server
   * couldn't be reached. Run once, when the app opens. Never rejects.
   */
  async start(): Promise<void> {
    if (this.#all().length === 0) return;
    this.#edit((links) => links);
    await this.deleteMarked();
  }

  /**
   * Deletes the links of the Boards that this browser no longer has (§13.5.6). Run it with the State's Boards
   * after every change: the one rule covers a deletion, a Restore, a Sync download, and whatever else takes a
   * Board away. `replacements` counts the times
   * this tab replaced all of its data. Never rejects.
   */
  async follow(boards: State["boards"], replacements = 0): Promise<void> {
    // Another tab's Boards may be gone from the new data.
    if (replacements !== this.#replacements) this.#inOtherTabs.clear();
    this.#replacements = replacements;
    for (const id of this.#inOtherTabs)
      if (Object.hasOwn(boards, id)) this.#inOtherTabs.delete(id);
    const missing = new Set(
      this.#all()
        .filter(({ deleting }) => deleting === undefined)
        .map(({ boardId }) => boardId)
        .filter(
          (id) => !Object.hasOwn(boards, id) && !this.#inOtherTabs.has(id),
        ),
    );
    if (missing.size === 0) return;
    // A tab hears of a Board made in another only after it is stored, so what is stored decides. The storage
    // works in order: it has written the change that took the Board away, and not yet an undo that comes after.
    let stored: State["boards"];
    try {
      stored = (await this.#storage.snapshot()).state.boards;
    } catch (error) {
      console.error(
        "sortpile could not look for its Share links' Boards.",
        error,
      );
      return;
    }
    for (const id of missing)
      if (Object.hasOwn(stored, id)) {
        this.#inOtherTabs.add(id);
        missing.delete(id);
      }
    if (missing.size === 0) return;
    // Every tab hears that the Board went, and one of them deletes its links.
    await inOneTab(async () => {
      const isLeft = ({ boardId, deleting }: RememberedLink) =>
        deleting === undefined && missing.has(boardId);
      if (!this.#all().some(isLeft)) return;
      // Marked first, so that a link the server isn't told about now is deleted when the app next opens.
      this.#edit((links) =>
        links.map((link) =>
          isLeft(link) ? { ...link, deleting: true } : link,
        ),
      );
      await this.#deleteMarked();
    });
  }

  /** Tells the server of the links whose Board went. Never rejects: `undeleted` says what is left. */
  async deleteMarked(): Promise<void> {
    if (this.#marked().length > 0) await inOneTab(() => this.#deleteMarked());
  }

  async #deleteMarked(): Promise<void> {
    const marked = this.#marked();
    if (marked.length === 0) return;
    this.#deletionFailed = false;
    this.#changed();
    await Promise.all(
      marked.map(async (link) => {
        try {
          await this.delete(link);
        } catch (error) {
          console.error("sortpile could not delete a Share link yet.", error);
          this.#deletionFailed = true;
          // Once it ends by itself, `undeleted` no longer counts it.
          setTimeout(() => this.#changed(), link.expiresAt - this.#now());
        }
      }),
    );
    this.#changed();
  }
}

/** `App` provides them; any component below it gets them with `getShareLinks()`. */
export const [getShareLinks, setShareLinks] = createContext<ShareLinks>();
