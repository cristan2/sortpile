import { MemoryStorage } from "@sortpile/core";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  isUserBusy,
  openSyncChannel,
  startSync,
  SYNC_NAME,
  type SyncedStore,
} from "./browser.ts";
import type { RemoteFile } from "./remoteFile.ts";

const page = (fields: {
  dragging?: boolean;
  dialog?: boolean;
  textField?: boolean;
}) =>
  ({
    documentElement: {
      classList: { contains: () => fields.dragging ?? false },
    },
    querySelector: () => (fields.dialog === true ? {} : null),
    activeElement: { matches: () => fields.textField ?? false },
  }) as unknown as Document;

describe("isUserBusy", () => {
  it("is true during a drag, in a dialog and in a text field", () => {
    expect(isUserBusy(page({}))).toBe(false);
    expect(isUserBusy(page({ dragging: true }))).toBe(true);
    expect(isUserBusy(page({ dialog: true }))).toBe(true);
    expect(isUserBusy(page({ textField: true }))).toBe(true);
  });
});

describe("Sync in a page", () => {
  const channels: BroadcastChannel[] = [];
  afterEach(() => {
    for (const channel of channels.splice(0)) channel.close();
    vi.useRealTimers();
  });

  function setup() {
    let changed: () => void = () => {};
    const store = {
      takeSyncedCopy: vi.fn(async () => true),
      reload: vi.fn(async () => {}),
      onCountedChange: (listener: () => void) => void (changed = listener),
    } satisfies SyncedStore;
    const channel = openSyncChannel(store);
    channels.push(channel);
    return { store, channel, change: () => changed() };
  }

  it("loads the data again when another tab has taken the synced copy", async () => {
    const { store } = setup();
    const other = new BroadcastChannel(SYNC_NAME);
    channels.push(other);
    other.postMessage(null);
    await vi.waitFor(() => expect(store.reload).toHaveBeenCalledOnce());
  });

  it("uploads when the user leaves the tab with a change waiting", async () => {
    const { store, channel, change } = setup();
    const events = new EventTarget();
    const hidden = Object.assign(events, {
      ...page({}),
      visibilityState: "hidden",
    }) as unknown as Document;
    const remote: RemoteFile = {
      revision: async () => null,
      download: async () => null,
      upload: vi.fn(async () => ({ revision: "r1" })),
    };
    const storage = new MemoryStorage();
    const runner = startSync({
      store,
      storage,
      remote,
      channel,
      saveBackup: () => {},
      isLinked: () => true,
      page: hidden,
    });
    change();
    expect(runner.status.kind).toBe("waiting");
    hidden.dispatchEvent(new Event("visibilitychange"));
    await vi.waitFor(() => expect(runner.status.kind).toBe("idle"));
    expect(remote.upload).toHaveBeenCalledOnce();
    expect((await storage.syncPosition()).sync).toMatchObject({
      revision: "r1",
      changeCount: 0,
    });
  });
});
