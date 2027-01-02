import "fake-indexeddb/auto";
import {
  copyIdOf,
  currentSchema,
  fromBackup,
  sequentialIds,
  toBackup,
  type State,
} from "@sortpile/core";
import { describe, expect, it, vi } from "vitest";
import { Session } from "../state/session.ts";
import { IndexedDbStorage } from "../storage/indexedDb.ts";
import type { RemoteFile, RemoteText } from "./remoteFile.ts";
import {
  HOLD_INTERVAL_MS,
  RETURN_CHECK_INTERVAL_MS,
  SyncRunner,
  UPLOAD_DELAY_MS,
  UPLOAD_MAX_DELAY_MS,
  type SyncStatus,
} from "./runner.ts";

/** A remote file in memory. `during` runs once, in the middle of the next call of that method. */
class FakeRemote implements RemoteFile {
  file: RemoteText | null = null;
  readonly calls: string[] = [];
  during: Partial<Record<"revision" | "download" | "upload", () => unknown>> =
    {};
  /** The next upload is stored, and its answer never arrives. */
  loseAnswer = false;
  offline = false;
  #revisions = 0;

  /** Another browser's upload. */
  put(text: string): void {
    this.file = { text, revision: `r${++this.#revisions}` };
  }

  async revision() {
    await this.#called("revision");
    return this.file?.revision ?? null;
  }

  async download() {
    const file = this.file;
    await this.#called("download");
    return file;
  }

  async upload(text: string, expected: string | null) {
    await this.#called("upload");
    if ((this.file?.revision ?? null) !== expected) return "changed";
    this.put(text);
    if (this.loseAnswer) {
      this.loseAnswer = false;
      throw new Error("The connection was lost.");
    }
    return { revision: this.file!.revision };
  }

  async #called(method: "revision" | "download" | "upload") {
    this.calls.push(method);
    if (this.offline) throw new Error("offline");
    const during = this.during[method];
    delete this.during[method];
    await during?.();
  }
}

let databases = 0;
let copies = 0;

/** One browser: its database, its lock, its clock, and the tabs opened in it. */
function browser(remote: RemoteFile) {
  const name = `sync${++databases}`;
  let now = 0;
  let last: Promise<unknown> = Promise.resolve();
  const timers = new Map<object, { at: number; run: () => void }>();
  const listeners = new Set<() => void>();
  const reloads: Promise<void>[] = [];

  /** Waits until no check runs and no tab loads. */
  const settle = async () => {
    for (let before; before !== last;) {
      before = last;
      await last;
      await Promise.all(reloads);
      // The end of a check's own promise, after the lock's.
      await new Promise((resolve) => setTimeout(resolve));
    }
  };

  async function tab() {
    const storage = await IndexedDbStorage.open(name);
    const saved: string[] = [];
    const statuses: SyncStatus[] = [];
    let busy = false;
    let linked = true;
    const session: Session = new Session(
      await storage.load(),
      storage,
      { newId: sequentialIds(`${name}-${listeners.size}-`), now: () => now },
      undefined,
      undefined,
      undefined,
      () => runner.changed(),
    );
    const listener = () => void reloads.push(session.reload());
    listeners.add(listener);
    const runner = new SyncRunner({
      remote,
      storage,
      takeSyncedCopy: (state, sync) => session.takeSyncedCopy(state, sync),
      isBusy: () => busy,
      saveBackup: (text) => void saved.push(text),
      announceDownload: () => {
        for (const other of listeners) if (other !== listener) other();
      },
      lock: (work) => {
        const result = last.then(work);
        last = result.catch(() => {});
        return result;
      },
      timers: {
        set: (run, ms) => {
          const timer = {};
          timers.set(timer, { at: now + ms, run });
          return timer;
        },
        clear: (timer) => void timers.delete(timer as object),
      },
      now: () => now,
      newCopyId: () => `copy${++copies}`,
      isLinked: () => linked,
      onStatus: (status) => statuses.push(status),
    });
    return {
      session,
      storage,
      runner,
      saved,
      statuses,
      setBusy: (value: boolean) => (busy = value),
      unlink: () => (linked = false),
      add: (text: string) => session.do({ kind: "addItemsFromLines", text }),
    };
  }

  /** Lets time pass, runs the timers due, and waits for the checks they start. */
  const pass = async (ms: number) => {
    now += ms;
    for (const [timer, { at, run }] of [...timers]) {
      if (at > now) continue;
      timers.delete(timer);
      run();
    }
    await settle();
  };
  return { tab, pass, settle, timers };
}

type Tab = Awaited<ReturnType<ReturnType<typeof browser>["tab"]>>;

const texts = (state: State) =>
  Object.values(state.items)
    .map((item) => item.text)
    .sort();
const remoteTexts = (remote: FakeRemote) =>
  texts(fromBackup(remote.file!.text));
/** What is stored, not what the tab shows. */
const storedTexts = async (tab: Tab) => texts(await tab.storage.load());

/** Two browsers that both hold "a", and have synced. */
async function linked() {
  const remote = new FakeRemote();
  const here = browser(remote);
  const there = browser(remote);
  const one = await here.tab();
  one.add("a");
  await one.runner.check();
  const two = await there.tab();
  await two.runner.check();
  expect(texts(two.session.state)).toEqual(["a"]);
  remote.calls.length = 0;
  return { remote, here, there, one, two };
}

describe("a check (§17.2.1)", () => {
  it("does nothing when neither side has changed", async () => {
    const { remote, one } = await linked();
    await one.runner.check();
    expect(remote.calls).toEqual(["revision"]);
    expect(one.runner.status).toEqual({ kind: "idle" });
  });

  it("uploads this browser's change, and the other browser downloads it", async () => {
    const { remote, one, two } = await linked();
    one.add("b");
    await one.runner.check();
    expect(remoteTexts(remote)).toEqual(["a", "b"]);
    await two.runner.check();
    expect(texts(two.session.state)).toEqual(["a", "b"]);
    expect(await storedTexts(two)).toEqual(["a", "b"]);
    expect(two.session.canUndo).toBe(false);
    // Taking it was not a change: nothing goes back up.
    remote.calls.length = 0;
    await two.runner.check();
    expect(remote.calls).toEqual(["revision"]);
  });

  it("reports a conflict when both have changed, and replaces neither", async () => {
    const { remote, one, two } = await linked();
    one.add("b");
    await one.runner.check();
    two.add("c");
    await two.runner.check();
    expect(two.runner.status).toEqual({ kind: "conflict", later: false });
    expect(await storedTexts(two)).toEqual(["a", "c"]);
    expect(remoteTexts(remote)).toEqual(["a", "b"]);
  });

  it.each([false, true])(
    "uploads when the synced copy was deleted (changed here: %s)",
    async (changed) => {
      const { remote, one } = await linked();
      remote.file = null;
      if (changed) one.add("b");
      await one.runner.check();
      expect(remoteTexts(remote)).toEqual(changed ? ["a", "b"] : ["a"]);
      expect(one.runner.status).toEqual({ kind: "idle" });
    },
  );

  it("keeps this browser's device-only settings through a download", async () => {
    const { one, two } = await linked();
    two.session.setTheme("dark");
    one.add("b");
    one.session.setTheme("light");
    await one.runner.check();
    await two.runner.check();
    expect(texts(two.session.state)).toEqual(["a", "b"]);
    expect(two.session.state.settings.theme).toBe("dark");
    expect((await two.storage.load()).settings.theme).toBe("dark");
  });
});

describe("the device-only settings stored by another tab (§17.4)", () => {
  it("survive a download, and each tab goes on showing its own", async () => {
    const { here, one, two } = await linked();
    const other = await here.tab();
    other.session.setTheme("dark");
    two.add("b");
    await two.runner.check();
    await one.runner.check();
    await here.settle();
    expect((await one.storage.load()).settings.theme).toBe("dark");
    expect(other.session.state.settings.theme).toBe("dark");
    expect(one.session.state.settings.theme).toBe("system");
  });
});

describe("the first sync (§17.1.3)", () => {
  it("takes the synced copy unasked only into a browser with nothing in it", async () => {
    const { remote, one } = await linked();
    const fresh = await browser(remote).tab();
    fresh.session.createStarterBoard();
    await fresh.runner.check();
    expect(texts(fresh.session.state)).toEqual(["a"]);
    expect(fresh.saved).toEqual([]);

    const piled = await browser(remote).tab();
    piled.session.do({ kind: "createPile", name: "Articles" });
    await piled.runner.check();
    expect(piled.runner.status.kind).toBe("conflict");

    const used = await browser(remote).tab();
    used.add("z");
    await used.runner.check();
    expect(used.runner.status.kind).toBe("conflict");
    expect(texts(used.session.state)).toEqual(["z"]);
    expect(remoteTexts(remote)).toEqual(texts(one.session.state));
  });
});

describe("changes under a check", () => {
  it("uploads an edit made during an upload afterwards", async () => {
    const { remote, here, one } = await linked();
    one.add("b");
    remote.during.upload = () => one.add("c");
    await one.runner.check();
    expect(remoteTexts(remote)).toEqual(["a", "b"]);
    expect(one.runner.status).toEqual({ kind: "waiting" });
    expect(await one.storage.syncPosition()).toMatchObject({
      changeCount: 3,
      sync: { changeCount: 2 },
    });
    await here.pass(UPLOAD_DELAY_MS);
    expect(remoteTexts(remote)).toEqual(["a", "b", "c"]);
    expect(one.runner.status).toEqual({ kind: "idle" });
  });

  it("uploads that edit even when the app closed before it could", async () => {
    const { remote, here, one } = await linked();
    one.add("b");
    remote.during.upload = () => one.add("c");
    await one.runner.check();
    const reopened = await here.tab();
    await reopened.runner.check();
    expect(remoteTexts(remote)).toEqual(["a", "b", "c"]);
  });

  it("doesn't overwrite a synced copy that changed between the check and the upload", async () => {
    const { remote, one, two } = await linked();
    two.add("c");
    one.add("b");
    remote.during.upload = () => two.runner.check();
    await one.runner.check();
    expect(remoteTexts(remote)).toEqual(["a", "c"]);
    expect(one.runner.status.kind).toBe("conflict");
    expect(await storedTexts(one)).toEqual(["a", "b"]);
  });

  it("doesn't lose an edit made during a download", async () => {
    const { remote, one, two } = await linked();
    one.add("b");
    await one.runner.check();
    remote.during.download = () => two.add("c");
    await two.runner.check();
    expect(await storedTexts(two)).toEqual(["a", "c"]);
    expect(two.runner.status.kind).toBe("conflict");
  });

  it("gives up for a while when the synced copy changes every time", async () => {
    const { remote, here, one } = await linked();
    const upload = remote.upload.bind(remote);
    remote.upload = () => Promise.resolve("changed");
    one.add("b");
    await one.runner.check();
    expect(one.runner.status).toEqual({ kind: "waiting" });
    remote.upload = upload;
    await here.pass(UPLOAD_DELAY_MS);
    expect(remoteTexts(remote)).toEqual(["a", "b"]);
  });
});

describe("an upload whose answer is lost", () => {
  it("is recognized by its data after the app is opened again, without asking", async () => {
    const { remote, here, one } = await linked();
    one.add("b");
    remote.loseAnswer = true;
    await one.runner.check();
    expect(one.runner.status.kind).toBe("failed");
    const reopened = await here.tab();
    // Fetched data and device-only settings that came since don't matter.
    reopened.session.setTheme("dark");
    remote.calls.length = 0;
    await reopened.runner.check();
    expect(reopened.runner.status).toEqual({ kind: "idle" });
    expect(remote.calls).toEqual(["revision", "download"]);
    expect((await reopened.storage.syncPosition()).sync).toMatchObject({
      revision: remote.file!.revision,
      changeCount: 2,
    });
  });

  it("is recognized in the same tab after another edit, which is then uploaded", async () => {
    const { remote, one } = await linked();
    one.add("b");
    remote.loseAnswer = true;
    await one.runner.check();
    one.add("c");
    await one.runner.check();
    expect(one.statuses.map(({ kind }) => kind)).not.toContain("conflict");
    expect(remoteTexts(remote)).toEqual(["a", "b", "c"]);
    expect(one.runner.status).toEqual({ kind: "idle" });
  });
});

describe("a conflict (§17.5)", () => {
  async function conflict() {
    const env = await linked();
    env.one.add("b");
    await env.one.runner.check();
    env.two.add("c");
    await env.two.runner.check();
    env.remote.calls.length = 0;
    return env;
  }

  it("keeps this browser's data, saving the synced copy first", async () => {
    const { remote, one, two } = await conflict();
    remote.during.upload = () => expect(two.saved).toHaveLength(1);
    await two.runner.keep("this-browser");
    expect(texts(fromBackup(two.saved[0]!))).toEqual(["a", "b"]);
    expect(remoteTexts(remote)).toEqual(["a", "c"]);
    expect(two.runner.status).toEqual({ kind: "idle" });
    await one.runner.check();
    expect(texts(one.session.state)).toEqual(["a", "c"]);
  });

  it("keeps the synced copy, saving this browser's data first, even with the dialog open", async () => {
    const { two } = await conflict();
    two.setBusy(true);
    await two.runner.keep("synced-copy");
    expect(texts(fromBackup(two.saved[0]!))).toEqual(["a", "c"]);
    expect(texts(two.session.state)).toEqual(["a", "b"]);
    expect(two.runner.status).toEqual({ kind: "idle" });
  });

  it("replaces nothing when the copy not kept can't be saved", async () => {
    const { remote, two } = await conflict();
    vi.spyOn(two.saved, "push").mockImplementation(() => {
      throw new Error("no room");
    });
    await two.runner.keep("synced-copy");
    expect(two.runner.status.kind).toBe("failed");
    expect(texts(two.session.state)).toEqual(["a", "c"]);
    expect(remoteTexts(remote)).toEqual(["a", "b"]);
  });

  it("asks again when the synced copy is not the one it asked about", async () => {
    const { remote, one, two } = await conflict();
    one.add("d");
    await one.runner.check();
    await two.runner.keep("this-browser");
    expect(two.saved).toEqual([]);
    expect(remoteTexts(remote)).toEqual(["a", "b", "d"]);
    expect(two.runner.status).toEqual({ kind: "conflict", later: false });
    await two.runner.keep("this-browser");
    expect(remoteTexts(remote)).toEqual(["a", "c"]);
  });

  it("uploads an edit made while the choice is carried out", async () => {
    const { remote, there, two } = await conflict();
    remote.during.upload = () => two.add("d");
    await two.runner.keep("this-browser");
    expect(remoteTexts(remote)).toEqual(["a", "c"]);
    expect(two.runner.status).toEqual({ kind: "waiting" });
    await there.pass(UPLOAD_DELAY_MS);
    expect(remoteTexts(remote)).toEqual(["a", "c", "d"]);
    expect(two.runner.status).toEqual({ kind: "idle" });
  });

  it("uploads the edits of a tab that still shows a conflict settled in another", async () => {
    const { remote, there, two } = await conflict();
    const other = await there.tab();
    await other.runner.check();
    expect(other.runner.status.kind).toBe("conflict");
    await two.runner.keep("synced-copy");
    await there.settle();
    other.add("d");
    await there.pass(UPLOAD_DELAY_MS);
    expect(remoteTexts(remote)).toEqual(["a", "b", "d"]);
    expect(other.runner.status).toEqual({ kind: "idle" });
  });

  it.each([
    { keep: "synced-copy", kept: ["a", "b"], saved: ["a", "c"] },
    { keep: "this-browser", kept: ["a", "c"], saved: ["a", "b"] },
  ] as const)(
    "keeps the $keep and saves the other, though the synced copy was deleted since",
    async ({ keep, kept, saved }) => {
      const { remote, two } = await conflict();
      remote.file = null;
      await two.runner.keep(keep);
      expect(two.saved.map((text) => texts(fromBackup(text)))).toEqual([saved]);
      expect(await storedTexts(two)).toEqual(kept);
      expect(remoteTexts(remote)).toEqual(kept);
      expect(two.runner.status).toEqual({ kind: "idle" });
    },
  );

  it("saves again what it replaces, when an edit comes while it takes a copy deleted since", async () => {
    const { remote, two } = await conflict();
    remote.file = null;
    const { snapshot } = two.storage;
    vi.spyOn(two.storage, "snapshot").mockImplementationOnce(() => {
      two.add("d");
      return snapshot.call(two.storage);
    });
    await two.runner.keep("synced-copy");
    expect(texts(fromBackup(two.saved.at(-1)!))).toEqual(["a", "c", "d"]);
    expect(remoteTexts(remote)).toEqual(["a", "b"]);
  });

  it("uploads and downloads nothing after Decide later, until the user chooses", async () => {
    const { remote, there, two } = await conflict();
    two.runner.decideLater();
    two.add("d");
    await there.pass(UPLOAD_DELAY_MS);
    // The check asks for the revision only.
    expect(remote.calls).toEqual(["revision"]);
    expect(two.runner.status).toEqual({ kind: "conflict", later: true });
    await two.runner.keep("this-browser");
    expect(remoteTexts(remote)).toEqual(["a", "c", "d"]);
  });
});

describe("a synced copy made again after it was deleted (§17.5)", () => {
  /** One has synced "b", which two never saw. The copy is deleted, and two uploads its old data. */
  async function madeAgain() {
    const env = await linked();
    env.one.add("b");
    await env.one.runner.check();
    env.remote.file = null;
    await env.two.runner.check();
    expect(remoteTexts(env.remote)).toEqual(["a"]);
    return env;
  }

  it("is not taken unasked by a browser with newer data that has nothing to upload", async () => {
    const { one } = await madeAgain();
    await one.runner.check();
    expect(one.runner.status).toEqual({ kind: "conflict", later: false });
    expect(await storedTexts(one)).toEqual(["a", "b"]);
    // Nor when the app is opened again, or after the choice was put off.
    one.runner.decideLater();
    await one.runner.check();
    expect(await storedTexts(one)).toEqual(["a", "b"]);
  });

  it("can be taken, once this browser's data is saved, even with the dialog open", async () => {
    const { remote, one, two } = await madeAgain();
    await one.runner.check();
    one.setBusy(true);
    await one.runner.keep("synced-copy");
    expect(one.saved.map((text) => texts(fromBackup(text)))).toEqual([
      ["a", "b"],
    ]);
    expect(await storedTexts(one)).toEqual(["a"]);
    // The two browsers then go on without asking.
    one.setBusy(false);
    one.add("c");
    await one.runner.check();
    await two.runner.check();
    expect(texts(two.session.state)).toEqual(["a", "c"]);
    expect(remoteTexts(remote)).toEqual(["a", "c"]);
  });

  it("can be replaced, once it is saved, and keeps its id, so only this browser was asked", async () => {
    const { remote, one, two } = await madeAgain();
    const id = copyIdOf(remote.file!.text);
    await one.runner.check();
    await one.runner.keep("this-browser");
    expect(one.saved.map((text) => texts(fromBackup(text)))).toEqual([["a"]]);
    expect(copyIdOf(remote.file!.text)).toBe(id);
    await two.runner.check();
    expect(texts(two.session.state)).toEqual(["a", "b"]);
  });

  it("asks nothing when it holds the same data, and goes on from there", async () => {
    const { remote, one, two } = await linked();
    remote.file = null;
    await two.runner.check();
    await one.runner.check();
    expect(one.runner.status).toEqual({ kind: "idle" });
    two.add("b");
    await two.runner.check();
    await one.runner.check();
    expect(texts(one.session.state)).toEqual(["a", "b"]);
  });

  it("keeps one id through every upload, and a new copy gets another", async () => {
    const { remote, one, two } = await linked();
    const id = copyIdOf(remote.file!.text);
    expect(id).not.toBeNull();
    one.add("b");
    await one.runner.check();
    await two.runner.check();
    two.add("c");
    await two.runner.check();
    expect(copyIdOf(remote.file!.text)).toBe(id);
    remote.file = null;
    await two.runner.check();
    expect(copyIdOf(remote.file!.text)).not.toBe(id);
  });

  it("asks about a Backup put there by hand, which has no id", async () => {
    const { remote, one, two } = await linked();
    one.add("b");
    await one.runner.check();
    remote.put(toBackup(two.session.state));
    await one.runner.check();
    expect(one.runner.status.kind).toBe("conflict");
    expect(await storedTexts(one)).toEqual(["a", "b"]);
  });
});

describe("a synced copy that can't be read", () => {
  const newer = (text: string) =>
    text.replace(
      `"schemaVersion": ${currentSchema.version}`,
      `"schemaVersion": ${currentSchema.version + 1}`,
    );

  it.each([false, true])(
    "is left alone when a newer version made it (changed here: %s)",
    async (changed) => {
      const { remote, here, one } = await linked();
      remote.put(newer(remote.file!.text));
      const { text } = remote.file!;
      if (changed) one.add("b");
      await one.runner.check();
      expect(one.runner.status).toEqual({ kind: "newer-schema" });
      one.add("c");
      await here.pass(UPLOAD_DELAY_MS);
      await one.runner.keep("this-browser");
      await one.runner.check();
      expect(one.runner.status).toEqual({ kind: "newer-schema" });
      expect(remote.file!.text).toBe(text);
      expect(remote.calls).not.toContain("upload");
      expect(texts(one.session.state)).toEqual(
        changed ? ["a", "b", "c"] : ["a", "c"],
      );
    },
  );

  it("is left alone when it is damaged", async () => {
    const { remote, one } = await linked();
    remote.put("{");
    one.add("b");
    await one.runner.check();
    expect(one.runner.status.kind).toBe("failed");
    expect(remote.file!.text).toBe("{");
    expect(texts(one.session.state)).toEqual(["a", "b"]);
  });
});

describe("two tabs of one browser", () => {
  it("upload what both have stored, not what one shows", async () => {
    const { remote, here, one } = await linked();
    const other = await here.tab();
    other.add("b");
    await one.runner.check();
    expect(remoteTexts(remote)).toEqual(["a", "b"]);
    expect(texts(one.session.state)).toEqual(["a"]);
    remote.calls.length = 0;
    await other.runner.check();
    expect(remote.calls).toEqual(["revision"]);
  });

  it("sync one at a time, so one change is uploaded once", async () => {
    const { remote, here, one } = await linked();
    const other = await here.tab();
    one.add("b");
    await Promise.all([one.runner.check(), other.runner.check()]);
    expect(remote.calls).toEqual(["revision", "upload", "revision"]);
  });

  it("both show a download, and the next edit of either keeps it", async () => {
    const { remote, here, one, two } = await linked();
    const other = await here.tab();
    two.add("b");
    await two.runner.check();
    await one.runner.check();
    await here.settle();
    expect(texts(other.session.state)).toEqual(["a", "b"]);
    other.add("c");
    expect(await storedTexts(one)).toEqual(["a", "b", "c"]);
    await other.runner.check();
    expect(remoteTexts(remote)).toEqual(["a", "b", "c"]);
  });

  it("refuse an edit to data that a download has just replaced, and say so", async () => {
    const { here, one, two } = await linked();
    const other = await here.tab();
    two.add("b");
    await two.runner.check();
    // The other tab hears of the download only after its edit.
    const { sync, changeCount } = await one.storage.syncPosition();
    await one.session.takeSyncedCopy(two.session.state, {
      ...sync!,
      revision: "r2",
      changeCount,
    });
    other.add("lost");
    await vi.waitFor(() =>
      expect(texts(other.session.state)).toEqual(["a", "b"]),
    );
    expect(other.session.error).toMatch(/was not saved/);
    expect(await storedTexts(one)).toEqual(["a", "b"]);
  });
});

describe("when it syncs (§17.2.2)", () => {
  it("uploads a while after the last change", async () => {
    const { remote, here, one } = await linked();
    one.add("b");
    await here.pass(UPLOAD_DELAY_MS - 1);
    one.add("c");
    await here.pass(UPLOAD_DELAY_MS - 1);
    expect(remote.calls).toEqual([]);
    await here.pass(1);
    expect(remoteTexts(remote)).toEqual(["a", "b", "c"]);
  });

  it("uploads at the latest a while after the first change", async () => {
    const { remote, here, one } = await linked();
    const step = UPLOAD_DELAY_MS - 1;
    for (let passed = 0; passed + step < UPLOAD_MAX_DELAY_MS; passed += step) {
      one.add(`b${passed}`);
      expect(remote.calls).toEqual([]);
      await here.pass(step);
    }
    one.add("last");
    await here.pass(UPLOAD_MAX_DELAY_MS % step);
    expect(remote.calls).toContain("upload");
    expect(remoteTexts(remote)).toContain("last");
  });

  it("uploads at once when the user leaves, if something waits", async () => {
    const { remote, one } = await linked();
    await one.runner.leaving();
    expect(remote.calls).toEqual([]);
    one.add("b");
    await one.runner.leaving();
    expect(remoteTexts(remote)).toEqual(["a", "b"]);
  });

  it("checks when the user returns, but not again too soon", async () => {
    const { remote, here, one } = await linked();
    await one.runner.returned();
    expect(remote.calls).toEqual([]);
    await here.pass(RETURN_CHECK_INTERVAL_MS);
    await one.runner.returned();
    await one.runner.returned();
    expect(remote.calls).toEqual(["revision"]);
  });

  it("uploads and downloads at once when the user asks, whenever the last check was", async () => {
    const { remote, here, one, two } = await linked();
    await two.runner.checkNow();
    one.add("b");
    await one.runner.checkNow();
    expect(remoteTexts(remote)).toEqual(["a", "b"]);
    await here.pass(UPLOAD_MAX_DELAY_MS);
    await two.runner.checkNow();
    expect(texts(two.session.state)).toEqual(["a", "b"]);
    // The timer of the change uploaded is gone, so it isn't uploaded twice.
    expect(remote.calls.filter((call) => call === "upload")).toHaveLength(1);
  });

  it("asks again about a choice put off when the user asks for a check, also after a failed one", async () => {
    const { remote, one, two } = await linked();
    one.add("b");
    await one.runner.check();
    two.add("c");
    await two.runner.check();
    two.runner.decideLater();
    remote.offline = true;
    await two.runner.check();
    expect(two.runner.status.kind).toBe("failed");
    remote.offline = false;
    await two.runner.checkNow();
    expect(two.runner.status).toEqual({ kind: "conflict", later: false });
    expect(await storedTexts(two)).toEqual(["a", "c"]);
    expect(remoteTexts(remote)).toEqual(["a", "b"]);
  });

  it("tries again at the next check after a failure, and keeps the change", async () => {
    const { remote, here, one } = await linked();
    remote.offline = true;
    one.add("b");
    await here.pass(UPLOAD_DELAY_MS);
    expect(one.runner.status.kind).toBe("failed");
    remote.offline = false;
    await here.pass(RETURN_CHECK_INTERVAL_MS);
    await one.runner.returned();
    expect(remoteTexts(remote)).toEqual(["a", "b"]);
  });

  it("holds a download back while the user is busy (§17.2.5)", async () => {
    const { remote, there, one, two } = await linked();
    one.add("b");
    await one.runner.check();
    remote.calls.length = 0;
    two.setBusy(true);
    await two.runner.check();
    await there.pass(HOLD_INTERVAL_MS);
    await there.pass(HOLD_INTERVAL_MS);
    expect(two.runner.status).toEqual({ kind: "waiting" });
    expect(texts(two.session.state)).toEqual(["a"]);
    expect(remote.calls).toEqual(["revision"]);
    two.setBusy(false);
    await there.pass(HOLD_INTERVAL_MS);
    expect(texts(two.session.state)).toEqual(["a", "b"]);
  });

  it("says when no download is held back any more, also when Sync ends", async () => {
    const { there, one, two } = await linked();
    await two.runner.holdOver();
    one.add("b");
    await one.runner.check();
    two.setBusy(true);
    await two.runner.check();
    let shown: (string | undefined)[] | undefined;
    void two.runner.holdOver().then(() => (shown = texts(two.session.state)));
    await there.pass(HOLD_INTERVAL_MS);
    expect(shown).toBeUndefined();
    two.setBusy(false);
    await there.pass(HOLD_INTERVAL_MS);
    expect(shown).toEqual(["a", "b"]);

    one.add("c");
    await one.runner.check();
    two.setBusy(true);
    await two.runner.check();
    const over = two.runner.holdOver();
    two.runner.halt();
    await over;
  });

  it("holds it back when the user becomes busy during the download", async () => {
    const { remote, there, one, two } = await linked();
    one.add("b");
    await one.runner.check();
    remote.during.download = () => two.setBusy(true);
    await two.runner.check();
    expect(texts(two.session.state)).toEqual(["a"]);
    two.setBusy(false);
    await there.pass(HOLD_INTERVAL_MS);
    expect(texts(two.session.state)).toEqual(["a", "b"]);
  });

  it("stops for good, and forgets what it synced with", async () => {
    const { remote, here, one } = await linked();
    one.add("b");
    await one.runner.stop();
    one.add("c");
    await here.pass(UPLOAD_MAX_DELAY_MS);
    await one.runner.check();
    expect(remote.calls).toEqual([]);
    expect((await one.storage.syncPosition()).sync).toBeNull();
    // Another file linked later doesn't replace the data unasked.
    remote.put(toBackup({ ...one.session.state, items: {} }));
    const again = await here.tab();
    await again.runner.check();
    expect(again.runner.status.kind).toBe("conflict");
  });

  it("stops by itself when another tab has ended Sync, storing and asking nothing", async () => {
    const { remote, here, one } = await linked();
    one.add("b");
    one.unlink();
    await one.runner.check();
    one.add("c");
    await here.pass(UPLOAD_MAX_DELAY_MS);
    expect(remote.calls).toEqual([]);
  });

  it.each(["stop", "unlink"] as const)(
    "sends nothing more once Sync has ended during a check (%s)",
    async (how) => {
      const { remote, here, one } = await linked();
      const before = remote.file;
      one.add("b");
      remote.during.revision = () =>
        void (how === "stop" ? one.runner.stop() : one.unlink());
      await one.runner.check();
      await here.settle();
      expect(remote.calls).toEqual(["revision"]);
      expect(remote.file).toBe(before);
    },
  );

  it("replaces nothing once Sync has ended during a download", async () => {
    const { here, one, two, remote } = await linked();
    two.add("b");
    await two.runner.check();
    remote.during.download = () => void one.runner.stop();
    await one.runner.check();
    await here.settle();
    expect(await storedTexts(one)).toEqual(["a"]);
  });

  it("shows when it last synced before Dropbox has answered (§17.6)", async () => {
    const { remote, here } = await linked();
    const reopened = await here.tab();
    let shown: number | undefined;
    remote.during.revision = () => {
      shown = reopened.statuses.length;
    };
    await reopened.runner.check();
    expect(shown).toBe(1);
    expect(reopened.runner.syncedAt).toBe(0);
  });

  it("knows when it last synced, also after a reload without a connection (§17.6)", async () => {
    const { remote, here, one } = await linked();
    await here.pass(60_000);
    await one.runner.check();
    expect(one.runner.syncedAt).toBe(60_000);
    remote.offline = true;
    await here.pass(60_000);
    const reopened = await here.tab();
    await reopened.runner.check();
    expect(reopened.runner.status.kind).toBe("failed");
    expect(reopened.runner.syncedAt).toBe(60_000);
  });
});
