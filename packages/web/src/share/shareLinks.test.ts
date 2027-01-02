import {
  apply,
  DEFAULT_SHARE_CHOICES,
  emptyState,
  MemoryStorage,
  sequentialIds,
  type Context,
  type NewShareRequest,
  type State,
} from "@sortpile/core";
import { createHash } from "node:crypto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { memoryDeviceStorage, type DeviceStorage } from "../deviceStorage.ts";
import { Session } from "../state/session.ts";
import { decryptCopy } from "./encryption.ts";
import {
  loadShareLinks,
  parseShareLinks,
  SHARE_LINKS_KEY,
} from "./rememberedLinks.ts";
import { ShareLinks } from "./shareLinks.ts";

const HOUR_MS = 3_600_000;
const START = Date.UTC(2026, 11, 30);
let now = START;

const ctx: Context = { newId: sequentialIds("d11"), now: () => now };

/** A server that keeps links as the real one does, and can be out of reach. */
class FakeServer {
  readonly shares = new Map<string, NewShareRequest>();
  readonly deletions: string[] = [];
  reachable = true;
  #count = 0;
  /** An answer to give in place of its own. */
  answer: Response | undefined;

  readonly fetch: typeof fetch = async (input, init) => {
    if (!this.reachable) throw new TypeError("Failed to fetch");
    if (this.answer !== undefined) return this.answer;
    if (init?.method === "POST") {
      const request = JSON.parse(init.body as string) as NewShareRequest;
      const id = `share-${++this.#count}`;
      this.shares.set(id, request);
      const expiresAt = now + request.lifetimeHours * HOUR_MS;
      return Response.json({ id, expiresAt }, { status: 201 });
    }
    const id = (input as string).split("/").at(-1)!;
    this.deletions.push(id);
    const token = new Headers(init?.headers).get("x-sortpile-delete-token")!;
    const hash = createHash("sha256").update(token).digest("hex");
    const share = this.shares.get(id);
    if (share !== undefined && share.deleteTokenHash !== hash)
      return Response.json({ error: "no" }, { status: 403 });
    this.shares.delete(id);
    return new Response(null, { status: 204 });
  };
}

let server: FakeServer;
let device: DeviceStorage;
let storage: MemoryStorage;
let session: Session;
let links: ShareLinks;
let games: string;
let films: string;

/** What the app does after a change. */
const follow = () => links.follow(session.state.boards);
const make = (boardId: string, state: State = session.state) =>
  links.make(state, boardId, DEFAULT_SHARE_CHOICES, 12);
const openAgain = () =>
  new ShareLinks(storage, device, server.fetch, () => now);

beforeEach(() => {
  now = START;
  vi.spyOn(console, "error").mockImplementation(() => {});
  server = new FakeServer();
  device = memoryDeviceStorage();
  storage = new MemoryStorage();
  session = new Session(emptyState(), storage, ctx);
  games = session.createBoard("Games")!;
  films = session.createBoard("Films")!;
  links = openAgain();
});
afterEach(() => vi.restoreAllMocks());

describe("the Share links of this browser", () => {
  it("sends the server neither the key nor the delete token, and remembers both here", async () => {
    const link = await make(games);
    const [request] = [...server.shares.values()];
    expect(JSON.stringify(request)).not.toContain(link.key);
    expect(JSON.stringify(request)).not.toContain(link.deleteToken);
    expect(request?.lifetimeHours).toBe(12);
    const { encryptedCopy } = request!;
    expect((await decryptCopy({ encryptedCopy, key: link.key })).name).toBe(
      "Games",
    );
    expect(openAgain().of(games)).toEqual([link]);
    expect(openAgain().of(films)).toEqual([]);
    expect(JSON.stringify(session.state)).not.toContain(link.key);
  });

  it("lists the newest first, and drops those that have ended", async () => {
    const first = await make(games);
    now += HOUR_MS;
    const second = await make(games);
    expect(links.of(games)).toEqual([second, first]);
    now = first.expiresAt;
    expect(links.of(games)).toEqual([second]);
    await openAgain().start();
    expect(loadShareLinks(device)).toEqual([second]);
    now = second.expiresAt;
    await openAgain().start();
    expect(device.getItem(SHARE_LINKS_KEY)).toBeNull();
    // They end by themselves.
    expect(server.deletions).toEqual([]);
  });

  it("deletes one, and keeps it when the server can't", async () => {
    const link = await make(games);
    server.reachable = false;
    await expect(links.delete(link)).rejects.toThrow("can’t be reached");
    expect(links.of(games)).toEqual([link]);
    server.reachable = true;
    server.answer = Response.json({ error: "no" }, { status: 403 });
    await expect(links.delete(link)).rejects.toThrow("could not delete");
    expect(links.of(games)).toEqual([link]);
    server.answer = undefined;
    await links.delete(link);
    expect(links.of(games)).toEqual([]);
    expect(server.shares.size).toBe(0);
  });

  it("last as long as the page when the browser stores nothing", async () => {
    device = {
      ...memoryDeviceStorage(),
      setItem: () => {
        throw new Error("QuotaExceededError");
      },
    };
    links = openAgain();
    expect(links.kept).toBe(true);
    const link = await make(games);
    expect(links.kept).toBe(false);
    expect(links.of(games)).toEqual([link]);
    await links.delete(link);
    expect(links.of(games)).toEqual([]);
    expect(links.kept).toBe(true);
  });

  it("don't come back from a storage that is full", async () => {
    const memory = memoryDeviceStorage();
    let full = false;
    device = {
      ...memory,
      setItem: (key, value) => {
        if (full) throw new Error("QuotaExceededError");
        memory.setItem(key, value);
      },
    };
    links = openAgain();
    await make(games);
    full = true;
    const other = await make(films);
    session.do({ kind: "deleteBoard", boardId: games });
    await follow();
    await follow();
    expect(server.deletions).toHaveLength(1);
    expect(links.of(games)).toEqual([]);
    expect(links.of(films)).toEqual([other]);
  });

  it("are read back without what isn't a link", async () => {
    const link = await make(games);
    const stored = JSON.stringify([link, { ...link, key: 1 }, null, "x"]);
    expect(parseShareLinks(stored)).toEqual([link]);
    expect(parseShareLinks("nonsense")).toEqual([]);
    expect(parseShareLinks("{}")).toEqual([]);
    expect(parseShareLinks(null)).toEqual([]);
  });
});

describe("a Board that goes", () => {
  it("takes its links along, and undo brings back only the Board", async () => {
    await make(games);
    await make(games);
    const other = await make(films);
    await follow();
    expect(server.deletions).toEqual([]);

    session.do({ kind: "deleteBoard", boardId: games });
    const following = follow();
    // Before the links are gone, as a quick Ctrl+Z is.
    session.undo();
    await Promise.all([following, follow()]);
    expect(session.state.boards[games]?.name).toBe("Games");
    expect(links.of(games)).toEqual([]);
    expect(links.of(films)).toEqual([other]);
    expect([...server.shares.keys()]).toEqual([other.id]);
  });

  it("takes them when the server is reached again, though undo brought it back", async () => {
    await make(games);
    server.reachable = false;
    session.do({ kind: "deleteBoard", boardId: games });
    await follow();
    session.undo();
    await follow();
    expect(server.shares.size).toBe(1);
    expect(links.of(games)).toEqual([]);
    expect(links.undeleted).toBe(1);
    now += 12 * HOUR_MS;
    expect(links.undeleted).toBe(0);
    now = START;

    server.reachable = true;
    links = openAgain();
    expect(links.of(games)).toEqual([]);
    await links.start();
    expect(server.shares.size).toBe(0);
    expect(device.getItem(SHARE_LINKS_KEY)).toBeNull();
  });

  it("takes them with a Restore, but not when the Backup has the Board", async () => {
    const before = session.state;
    await make(games);
    await session.restore(before);
    await follow();
    expect(server.shares.size).toBe(1);
    await session.restore(emptyState());
    await follow();
    expect(server.shares.size).toBe(0);
  });

  it("takes another tab's links when this tab replaces all data", async () => {
    const mine = session.state;
    const { state, createdIds } = apply(
      mine,
      { kind: "createBoard", name: "Books" },
      ctx,
    );
    const books = createdIds[0]!;
    await storage.write({ boards: { [books]: state.boards[books]! } });
    await make(books, state);
    await links.follow(session.state.boards, 0);
    expect(server.shares.size).toBe(1);
    await session.restore(mine);
    await links.follow(session.state.boards, 1);
    expect(server.shares.size).toBe(0);
  });

  it("takes them with a Sync download", async () => {
    await make(games);
    const { changeCount } = await storage.snapshot();
    const sync = { copyId: "c", revision: "r", changeCount, syncedAt: now };
    expect(await session.takeSyncedCopy(emptyState(), sync)).toBe(true);
    await links.follow(session.state.boards, 1);
    expect(server.shares.size).toBe(0);
  });

  it("keeps its links when its deletion wasn't stored", async () => {
    await make(games);
    vi.spyOn(storage, "write").mockRejectedValueOnce(new Error("full"));
    session.do({ kind: "deleteBoard", boardId: games });
    await follow();
    expect(server.shares.size).toBe(1);
  });

  it("takes its links along once, though every tab sees it go", async () => {
    await make(games);
    const inOther = openAgain();
    session.do({ kind: "deleteBoard", boardId: games });
    const { boards } = session.state;
    await Promise.all([follow(), inOther.follow(boards)]);
    await inOther.follow(boards);
    expect(server.deletions).toEqual(["share-1"]);
    expect(links.of(games)).toEqual([]);
  });

  it("isn't one that another tab made, until that goes too", async () => {
    const snapshot = vi.spyOn(storage, "snapshot");
    // Another tab's Board, which this one hasn't heard of yet.
    const { state, createdIds } = apply(
      session.state,
      { kind: "createBoard", name: "Books" },
      ctx,
    );
    const books = createdIds[0]!;
    await storage.write({ boards: { [books]: state.boards[books]! } });
    await make(books, state);
    await follow();
    await follow();
    expect(server.shares.size).toBe(1);
    // Looked up once, not after every change.
    expect(snapshot).toHaveBeenCalledTimes(1);
    // This tab loads the data again, and then loses the Board.
    await session.reload();
    await follow();
    session.do({ kind: "deleteBoard", boardId: books });
    await follow();
    expect(server.shares.size).toBe(0);
  });

  it("keeps its links while the stored data can't be read", async () => {
    await make(games);
    session.do({ kind: "deleteBoard", boardId: games });
    vi.spyOn(storage, "snapshot").mockRejectedValueOnce(new Error("closed"));
    await follow();
    expect(links.of(games)).toHaveLength(1);
    await follow();
    expect(server.shares.size).toBe(0);
  });
});

describe("a link that can't be made", () => {
  const refusal = (status: number, error: string) =>
    Response.json({ error }, { status });

  it.each([
    ["too many", refusal(429, "You made too many links."), "too many links"],
    ["no room", refusal(507, "There is no room."), "There is no room."],
    ["too large", refusal(413, "Too large"), "too large to share"],
    ["an ended session", refusal(401, "Sign in"), "session has ended"],
    ["a broken server", refusal(500, "Secret"), "could not make the link"],
    ["a proxy's page", new Response("<html>"), "could not make the link"],
  ])("says why, and remembers nothing: %s", async (_, answer, message) => {
    server.answer = answer;
    await expect(make(games)).rejects.toThrow(message);
    expect(device.getItem(SHARE_LINKS_KEY)).toBeNull();
  });

  it("says when the server can't be reached", async () => {
    server.reachable = false;
    await expect(make(games)).rejects.toThrow("can’t be reached");
  });
});
