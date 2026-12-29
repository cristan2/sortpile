import {
  MAX_ENCRYPTED_COPY_BYTES,
  SHARE_COPY_VERSION,
  ShareCopyError,
  type ShareCopy,
} from "@sortpile/core";
import { createHash, randomBytes } from "node:crypto";
import { afterEach, describe, expect, it, vi } from "vitest";
import { fromBase64Url, toBase64Url } from "../base64url.ts";
import {
  decryptCopy,
  encryptCopy,
  MAX_COPY_BYTES,
  newDeleteToken,
  shareLinkUrl,
  ShareTooLargeError,
} from "./encryption.ts";

const copyNamed = (name: string): ShareCopy => ({
  version: SHARE_COPY_VERSION,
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
const encryptAnything = (value: unknown) => encryptCopy(value as ShareCopy);

afterEach(() => vi.restoreAllMocks());

describe("Share link encryption", () => {
  it("gives back the copy it encrypted", async () => {
    const encrypted = await encryptCopy(copy);
    expect(encrypted.key).toMatch(/^[\w-]{22}$/);
    expect(await decryptCopy(encrypted)).toEqual(copy);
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
        ShareCopyError,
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
      ).rejects.toThrow(ShareCopyError);
    }
    for (const length of [0, 5, 20])
      await expect(
        decryptCopy({
          encryptedCopy: toBase64Url(bytes.subarray(0, length)),
          key,
        }),
      ).rejects.toThrow(ShareCopyError);
  });

  it("refuses an unknown version", async () => {
    const encrypted = await encryptAnything({
      ...copy,
      version: SHARE_COPY_VERSION + 1,
    });
    await expect(decryptCopy(encrypted)).rejects.toThrow(ShareCopyError);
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
    ).rejects.toThrow(ShareCopyError);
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
