// The Share link store and its endpoints (SPEC §13.3), through the whole app.
import {
  DELETE_TOKEN_HEADER,
  MAX_ENCRYPTED_COPY_BYTES,
  SHARES_PATH,
  type NewShareRequest,
  type NewShareResponse,
  type ShareResponse,
} from "@sortpile/core";
import { createHash, randomBytes } from "node:crypto";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createApp, type AppOptions, type AppServices } from "../app.ts";
import { Sessions, type Person } from "../access/session.ts";
import { limitedPerson } from "../access/access.ts";
import { clientAddress, CLIENT_ADDRESS_HEADER } from "../client-address.ts";
import type { AccessSettings } from "../config.ts";
import {
  MAX_OPEN_SHARE_REQUESTS,
  MAX_NEW_SHARES,
  NEW_SHARE_WINDOW_MS,
  RequestLimiter,
} from "../limiter.ts";
import { MAX_NEW_SHARE_BODY_BYTES } from "./routes.ts";
import {
  CLEAN_UP_EVERY_MS,
  MAX_SHARES_BYTES,
  ShareStore,
  type ShareStoreOptions,
} from "./store.ts";

const HOUR_MS = 60 * 60 * 1000;
const TOKEN = "made-up-delete-token";
const hashOf = (token: string) =>
  createHash("sha256").update(token).digest("hex");
const SETTINGS: AccessSettings = {
  sessionSecret: "made-up-session-secret-of-40-characters!",
  origin: "https://sortpile.example",
  steamSignIn: true,
  blockedSteamIds: new Set(),
};
const ANA: Person = { way: "steam", steamId: "76561190000000001" };
const BOB: Person = { way: "steam", steamId: "76561190000000002" };

let folder: string;
let path: string;
let time: number;
const stores: ShareStore[] = [];
beforeEach(() => {
  folder = mkdtempSync(join(tmpdir(), "sortpile-shares-"));
  path = join(folder, "shares.db");
  time = 1_800_000_000_000;
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  for (const store of stores.splice(0)) store.close();
  rmSync(folder, { recursive: true });
});

function open(options: ShareStoreOptions = {}): ShareStore {
  const store = new ShareStore({ path, now: () => time, ...options });
  stores.push(store);
  return store;
}
function close(store: ShareStore): void {
  store.close();
  stores.splice(stores.indexOf(store), 1);
}

const newShare = (encryptedCopy: Uint8Array) => ({
  encryptedCopy,
  lifetimeHours: 1 as const,
  deleteTokenHash: hashOf(TOKEN),
});

function app(shares: ShareStore, options: AppOptions = {}) {
  const target = createApp({ shares } as unknown as AppServices, {
    webDist: folder,
    access: { settings: SETTINGS },
    ...options,
  });
  const cookieOf = (person: Person) => ({
    cookie: `__Host-sortpile-session=${new Sessions(SETTINGS, Date.now).open(person)}`,
  });
  return {
    target,
    make: (
      body: Partial<Record<keyof NewShareRequest, unknown>> = {},
      person: Person | undefined = ANA,
    ) =>
      target.request(SHARES_PATH, {
        method: "POST",
        headers: cookieOf(person),
        body: JSON.stringify({
          encryptedCopy: "AAEC_-8",
          lifetimeHours: 1,
          deleteTokenHash: hashOf(TOKEN),
          ...body,
        }),
      }),
    /** Without a session. */
    read: (id: string, headers = {}) =>
      target.request(`${SHARES_PATH}/${id}`, { headers }),
    /** Without a session. */
    remove: (id: string, token: string | undefined = TOKEN) =>
      target.request(`${SHARES_PATH}/${id}`, {
        method: "DELETE",
        headers: { [DELETE_TOKEN_HEADER]: token },
      }),
  };
}

describe("the Share link endpoints", () => {
  it("makes a link, which anyone reads until it ends", async () => {
    const { make, read } = app(open());
    const made = await make({ lifetimeHours: 12 });
    expect(made.status).toBe(201);
    const { id, expiresAt } = (await made.json()) as NewShareResponse;
    expect(id).toMatch(/^[\w-]{10}$/);
    expect(expiresAt).toBe(time + 12 * HOUR_MS);

    const createdAt = time;
    time = expiresAt - 1;
    const res = await read(id);
    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toBe("no-store");
    expect((await res.json()) as ShareResponse).toEqual({
      encryptedCopy: "AAEC_-8",
      createdAt,
      expiresAt,
    });

    time = expiresAt;
    const ended = await read(id);
    expect(ended.status).toBe(404);
    expect(ended.headers.get("cache-control")).toBe("no-store");
    expect((await read("neverwas00")).status).toBe(404);
  });

  it("makes no link without a session", async () => {
    const { target } = app(open());
    const res = await target.request(SHARES_PATH, {
      method: "POST",
      body: "{}",
    });
    expect(res.status).toBe(401);
  });

  it("deletes a link with its token only, and answers the same once it is gone", async () => {
    const { make, read, remove, target } = app(open());
    const { id } = (await (await make()).json()) as NewShareResponse;
    expect((await remove(id, "another token")).status).toBe(403);
    expect((await remove(id, hashOf(TOKEN))).status).toBe(403);
    const bare = await target.request(`${SHARES_PATH}/${id}`, {
      method: "DELETE",
    });
    expect(bare.status).toBe(403);
    expect((await read(id)).status).toBe(200);

    expect((await remove(id)).status).toBe(204);
    expect((await read(id)).status).toBe(404);
    expect((await remove(id)).status).toBe(204);
    expect((await remove("neverwas00")).status).toBe(204);
  });

  it.each([
    ["no copy", { encryptedCopy: undefined }],
    ["an empty copy", { encryptedCopy: "" }],
    ["a copy that isn't base64url", { encryptedCopy: "a+b/" }],
    ["a lifetime of 2 hours", { lifetimeHours: 2 }],
    ["a lifetime over a week", { lifetimeHours: 169 }],
    ["a lifetime as text", { lifetimeHours: "12" }],
    ["a hash that isn't one", { deleteTokenHash: "abc" }],
  ])("refuses %s", async (_name, body) => {
    expect((await app(open()).make(body)).status).toBe(400);
  });

  it("refuses a body that isn't JSON or an object", async () => {
    const { target } = app(open(), { access: undefined });
    for (const body of ["{", "null", '"x"'])
      expect(
        (await target.request(SHARES_PATH, { method: "POST", body })).status,
      ).toBe(400);
  });

  it("takes a copy at the limit and refuses one over it", async () => {
    const { make } = app(open());
    const base64 = (bytes: number) => randomBytes(bytes).toString("base64url");
    const limit = MAX_ENCRYPTED_COPY_BYTES;
    expect((await make({ encryptedCopy: base64(limit) })).status).toBe(201);
    expect((await make({ encryptedCopy: base64(limit + 1) })).status).toBe(413);
  });

  it("refuses a body over the limit before reading all of it", async () => {
    const { target } = app(open(), { access: undefined });
    let sent = 0;
    const body = new ReadableStream<Uint8Array>({
      pull(controller) {
        const chunk = new Uint8Array(64 * 1024).fill(65);
        sent += chunk.length;
        if (sent > 20 * MAX_NEW_SHARE_BODY_BYTES) controller.close();
        else controller.enqueue(chunk);
      },
    });
    const res = await target.request(SHARES_PATH, {
      method: "POST",
      body,
      duplex: "half",
    } as RequestInit);
    expect(res.status).toBe(413);
    expect(sent).toBeLessThan(2 * MAX_NEW_SHARE_BODY_BYTES);
  });

  it("logs nothing, not the id either when it fails", async () => {
    const logs = (["log", "warn", "error"] as const).map((method) =>
      vi.spyOn(console, method).mockImplementation(() => {}),
    );
    const store = open();
    const { make, read, remove } = app(store);
    const { id } = (await (await make()).json()) as NewShareResponse;
    await read(id);
    await remove(id);
    expect(logs.flatMap((log) => log.mock.calls)).toEqual([]);
    close(store);
    expect((await read(id)).status).toBe(500);
    const logged = logs.flatMap((log) => log.mock.calls.flat()).join("\n");
    expect(logged).not.toBe("");
    expect(logged).not.toContain(id);
  });
});

describe("the Share link limits", () => {
  it("lets each person make 20 links an hour, counting only those made", async () => {
    let clock = 0;
    const newShareLimiter = new RequestLimiter({
      person: limitedPerson,
      maxRequests: MAX_NEW_SHARES,
      windowMs: NEW_SHARE_WINDOW_MS,
      now: () => clock,
    });
    const { make } = app(open(), { newShareLimiter });
    expect((await make({ lifetimeHours: 2 })).status).toBe(400);
    for (let i = 0; i < 20; i++) expect((await make()).status).toBe(201);
    clock = HOUR_MS / 2;
    const refused = await make();
    expect(refused.status).toBe(429);
    expect(refused.headers.get("retry-after")).toBe("1800");
    expect(await refused.json()).toEqual({
      error:
        "You made too many links in the last hour. Try again in 30 minutes.",
    });
    expect((await make({}, BOB)).status).toBe(201);
    clock = HOUR_MS;
    expect((await make()).status).toBe(201);
  });

  it("limits reading and deleting together, by client address", async () => {
    const { target } = app(open(), {
      openShareLimiter: new RequestLimiter({
        person: clientAddress,
        maxRequests: MAX_OPEN_SHARE_REQUESTS,
        now: () => 0,
      }),
    });
    const ask = (method: string, address: string) =>
      target.request(`${SHARES_PATH}/neverwas00`, {
        method,
        headers: { [CLIENT_ADDRESS_HEADER]: address },
      });
    expect(MAX_OPEN_SHARE_REQUESTS).toBe(120);
    for (let i = 0; i < 60; i++) {
      expect((await ask("GET", "203.0.113.1")).status).toBe(404);
      expect((await ask("DELETE", "203.0.113.1")).status).toBe(204);
    }
    const refused = await ask("GET", "203.0.113.1");
    expect(refused.status).toBe(429);
    expect(refused.headers.get("retry-after")).toBe("60");
    expect((await ask("DELETE", "203.0.113.1")).status).toBe(429);
    expect((await ask("GET", "203.0.113.2")).status).toBe(404);
  });

  it("refuses a new link when the store is full, and keeps the old ones", async () => {
    expect(MAX_SHARES_BYTES).toBe(200 * 1024 * 1024);
    const newShareLimiter = new RequestLimiter({
      person: limitedPerson,
      maxRequests: 2,
      now: () => 0,
    });
    // Room for two copies of 5 bytes.
    const { make, read } = app(open({ maxBytes: 10 }), { newShareLimiter });
    const { id } = (await (await make()).json()) as NewShareResponse;
    time += HOUR_MS / 2;
    const second = (await (await make()).json()) as NewShareResponse;
    const full = await make({}, BOB);
    expect(full.status).toBe(507);
    expect(await full.json()).toHaveProperty("error");
    expect((await read(id)).status).toBe(200);
    expect((await read(second.id)).status).toBe(200);
    // The first one ends, and makes room. Bob's refused link didn't count.
    time += HOUR_MS / 2;
    expect((await make({}, BOB)).status).toBe(201);
    expect((await read(second.id)).status).toBe(200);
  });
});

describe("ShareStore", () => {
  const MARK = "a copy to look for in the file";
  /** Larger than a page of the file, so that it takes pages of its own too. */
  const marked = Buffer.from(MARK.repeat(1000));
  const isInFile = () => readFileSync(path).includes(MARK);

  it("deletes an ended copy from the file when it opens", () => {
    const store = open();
    store.add(newShare(marked));
    close(store);
    expect(isInFile()).toBe(true);
    time += HOUR_MS;
    open();
    expect(isInFile()).toBe(false);
  });

  it("deletes many ended copies at once", () => {
    const store = open();
    for (let i = 0; i < 45; i++) store.add(newShare(marked));
    close(store);
    time += HOUR_MS;
    open();
    expect(isInFile()).toBe(false);
  });

  it("deletes an ended copy from the file before a new one is added", () => {
    const store = open();
    store.add(newShare(marked));
    time += HOUR_MS;
    expect(isInFile()).toBe(true);
    store.add(newShare(Buffer.from("new")));
    expect(isInFile()).toBe(false);
  });

  it("deletes an ended copy from the file every hour, and keeps the others", () => {
    vi.useFakeTimers();
    const store = open();
    store.add(newShare(marked));
    const other = store.add({
      ...newShare(Buffer.from("other")),
      lifetimeHours: 12,
    });
    time += HOUR_MS;
    vi.advanceTimersByTime(CLEAN_UP_EVERY_MS - 1);
    expect(isInFile()).toBe(true);
    vi.advanceTimersByTime(1);
    expect(isInFile()).toBe(false);
    expect(store.get(other!.id)).toBeDefined();
  });

  it("deletes a copy from the file when its maker does", () => {
    const store = open();
    const { id } = store.add(newShare(marked))!;
    expect(store.delete(id, TOKEN)).toBe(true);
    expect(isInFile()).toBe(false);
  });

  it("keeps going when a clean-up fails, at the start or later", () => {
    vi.useFakeTimers();
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    open({
      now: () => {
        throw new Error("a message not to log");
      },
    });
    vi.advanceTimersByTime(2 * CLEAN_UP_EVERY_MS);
    expect(log).toHaveBeenCalledTimes(3);
    expect(log.mock.calls.flat().join("\n")).not.toContain("a message");
  });

  it("stores nothing but the copy, the token's hash and the two times", () => {
    open().add(newShare(marked));
    const db = new DatabaseSync(path);
    const columns = db.prepare("PRAGMA table_info(shares)").all();
    db.close();
    expect(columns.map((column) => column["name"])).toEqual([
      "id",
      "encrypted_copy",
      "delete_token_hash",
      "created_at",
      "expires_at",
    ]);
  });
});
