import {
  apply,
  DEFAULT_SHARE_CHOICES,
  emptyState,
  makeSharedCopy,
  sequentialIds,
  type Operation,
  MAX_ENCRYPTED_COPY_BYTES,
  SHARED_COPY_VERSION,
  SharedCopyError,
  type SharedCopy,
} from "@sortpile/core";
import { createHash, randomBytes } from "node:crypto";
import { afterEach, describe, expect, it, vi } from "vitest";
import { fromBase64Url, toBase64Url } from "../base64url.ts";
import {
  decryptCopy,
  encryptCopy,
  isShareLinkUrl,
  MAX_COPY_BYTES,
  newDeleteToken,
  shareLinkUrl,
  ShareTooLargeError,
} from "./encryption.ts";

const copyNamed = (name: string): SharedCopy => ({
  version: SHARED_COPY_VERSION,
  name,
  compact: false,
  columns: [
    {
      lists: [
        {
          title: "Next – ★",
          cards: [
            { targetUrl: "https://example.com/a", title: "A", checked: true },
            { text: "buy a controller 🎮" },
          ],
        },
      ],
    },
  ],
});
const copy = copyNamed("Games");

/** Encrypts any value as a copy, whatever the format says. */
const encryptAnything = (value: unknown) => encryptCopy(value as SharedCopy);

afterEach(() => vi.restoreAllMocks());

describe("Share link encryption", () => {
  it("gives back the copy it encrypted", async () => {
    const encrypted = await encryptCopy(copy);
    expect(encrypted.key).toMatch(/^[\w-]{22}$/);
    expect(await decryptCopy(encrypted)).toEqual(copy);
  });

  it("brings a Board of the State through copying, encryption, decryption and reading", async () => {
    const context = { newId: sequentialIds(), now: () => 1 };
    let state = emptyState();
    const run = (operation: Operation) => {
      const result = apply(state, operation, context);
      state = result.state;
      return result.createdIds;
    };
    const [boardId] = run({ kind: "createBoard", name: "Games" });
    const [listId] = run({ kind: "addList", boardId: boardId!, title: "Next" });
    const created = run({
      kind: "addItemsFromLines",
      text: "https://example.com/hades\nbuy a controller",
      listId: listId!,
    });
    const itemId = created[0]!;
    const cardId = created[2]!;
    run({ kind: "editCard", cardId, note: "after the sale", checked: true });
    state = {
      ...state,
      items: {
        ...state.items,
        [itemId]: {
          ...state.items[itemId]!,
          type: "game",
          preview: {
            title: "Hades",
            site: "Example",
            imageUrl: "https://example.com/hades.png",
            rating: 98,
            releaseDate: "2020-09-17",
            storeFacts: { platforms: ["windows"], hasDemo: false },
            fetchedAt: 1,
          },
          catalogEntry: {
            catalog: "igdb",
            id: "72",
            url: "https://igdb.example/72",
          },
          completionTimes: { normally: 7200, gameId: "72", fetchedAt: 1 },
        },
      },
    };
    const made = makeSharedCopy(state, boardId!, {
      ...DEFAULT_SHARE_CHOICES,
      notes: true,
    });
    expect(made.columns[0]!.lists[0]!.cards).toStrictEqual([
      {
        targetUrl: "https://example.com/hades",
        note: "after the sale",
        checked: true,
        type: "game",
        title: "Hades",
        site: "Example",
        imageUrl: "https://example.com/hades.png",
        rating: 98,
        releaseDate: "2020-09-17",
        storeFacts: { platforms: ["windows"], hasDemo: false },
        completionTimes: { normally: 7200 },
      },
      { text: "buy a controller" },
    ]);
    expect(await decryptCopy(await encryptCopy(made))).toStrictEqual(made);
  });

  it("uses a new key and a new IV each time", async () => {
    const [a, b] = [await encryptCopy(copy), await encryptCopy(copy)];
    expect(a.key).not.toBe(b.key);
    expect(a.encryptedCopy.slice(0, 16)).not.toBe(b.encryptedCopy.slice(0, 16));
  });

  it("refuses a wrong, short, long or malformed key", async () => {
    const { encryptedCopy, key } = await encryptCopy(copy);
    const other = (await encryptCopy(copy)).key;
    for (const wrong of [other, "", key.slice(0, 20), key + key, "no key!"])
      await expect(decryptCopy({ encryptedCopy, key: wrong })).rejects.toThrow(
        SharedCopyError,
      );
  });

  it("refuses a copy with a changed byte, wherever it is, or cut short", async () => {
    const { encryptedCopy, key } = await encryptCopy(copy);
    const bytes = fromBase64Url(encryptedCopy);
    for (const at of [0, 12, bytes.length - 1]) {
      const changed = bytes.slice();
      changed[at]! ^= 1;
      await expect(
        decryptCopy({ encryptedCopy: toBase64Url(changed), key }),
      ).rejects.toThrow(SharedCopyError);
    }
    for (const length of [0, 5, 20])
      await expect(
        decryptCopy({
          encryptedCopy: toBase64Url(bytes.subarray(0, length)),
          key,
        }),
      ).rejects.toThrow(SharedCopyError);
  });

  it("refuses an unknown version", async () => {
    const encrypted = await encryptAnything({
      ...copy,
      version: SHARED_COPY_VERSION + 1,
    });
    await expect(decryptCopy(encrypted)).rejects.toThrow(SharedCopyError);
  });

  it("refuses a copy that decompresses past the limit, without decompressing the rest", async () => {
    // 100 MB of spaces, encrypted by hand, since `encryptCopy` refuses it.
    const chunk = new Uint8Array(1024 * 1024).fill(32);
    const compressed = await new Response(
      new Blob(Array(100).fill(chunk))
        .stream()
        .pipeThrough(new CompressionStream("deflate-raw")),
    ).arrayBuffer();
    const key = crypto.getRandomValues(new Uint8Array(16));
    const iv = new Uint8Array(12);
    const encrypted = await crypto.subtle.encrypt(
      { name: "AES-GCM", iv },
      await crypto.subtle.importKey("raw", key, "AES-GCM", false, ["encrypt"]),
      compressed,
    );
    const bytes = new Uint8Array([...iv, ...new Uint8Array(encrypted)]);
    expect(bytes.length).toBeLessThan(MAX_ENCRYPTED_COPY_BYTES);

    let decoded = 0;
    const decode = TextDecoder.prototype.decode;
    vi.spyOn(TextDecoder.prototype, "decode").mockImplementation(function (
      this: TextDecoder,
      ...args
    ) {
      decoded += args[0]?.byteLength ?? 0;
      return decode.apply(this, args);
    });
    await expect(
      decryptCopy({
        encryptedCopy: toBase64Url(bytes),
        key: toBase64Url(key),
      }),
    ).rejects.toThrow(SharedCopyError);
    expect(decoded).toBeGreaterThan(0);
    expect(decoded).toBeLessThanOrEqual(MAX_COPY_BYTES);
  });

  it("refuses to make a copy that the server or the view would refuse", async () => {
    await expect(
      encryptCopy(copyNamed("x".repeat(MAX_COPY_BYTES))),
    ).rejects.toThrow(ShareTooLargeError);
    // Random text doesn't compress below the encrypted limit.
    const random = randomBytes(MAX_ENCRYPTED_COPY_BYTES * 1.5).toString("hex");
    await expect(encryptCopy(copyNamed(random))).rejects.toThrow(
      ShareTooLargeError,
    );
  });

  it("puts the key after the #, which isn't sent", () => {
    const url = new URL(shareLinkUrl("https://sortpile.example", "abc", "KEY"));
    expect(url.pathname).toBe("/share/abc");
    expect(url.hash).toBe("#KEY");
  });

  it("makes delete tokens with the hash the server works out", async () => {
    const { token, hash } = await newDeleteToken();
    expect(token).toMatch(/^[\w-]{43}$/);
    expect(hash).toBe(createHash("sha256").update(token).digest("hex"));
    expect((await newDeleteToken()).token).not.toBe(token);
  });
});

describe("isShareLinkUrl", () => {
  const key = "A".repeat(22);
  it("knows a link with its key, and no other address", () => {
    const url = shareLinkUrl("https://sortpile.example", "abcDEF_-12", key);
    expect(isShareLinkUrl(url)).toBe(true);
    expect(isShareLinkUrl(url.replace("#", "?fbclid=1#"))).toBe(true);
    expect(isShareLinkUrl(`${url}.`)).toBe(true);
    for (const other of [
      "https://sortpile.example/share/abcDEF_-12",
      `https://sortpile.example/share/abc#${key}`,
      `https://sortpile.example/app/abcDEF_-12#${key}`,
      "https://sortpile.example/share/abcDEF_-12#comments",
    ])
      expect(isShareLinkUrl(other)).toBe(false);
  });
});
