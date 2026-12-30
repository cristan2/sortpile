// The encryption of Share links (SPEC §13.2, ADR 0011). It is in the web app and not in `core`, since the
// server must never do any of it.
import {
  MAX_ENCRYPTED_COPY_BYTES,
  readSharedCopy,
  SHARE_ID_LENGTH,
  SHARE_PAGE_PATH,
  SharedCopyError,
  type SharedCopy,
} from "@sortpile/core";
import { fromBase64Url, toBase64Url } from "../base64url.ts";

/** Most bytes a copy may take once decompressed *(default, §13.4.5)*: 10 MB. */
export const MAX_COPY_BYTES = 10 * 1024 * 1024;

const COMPRESSION = "deflate-raw";
const CIPHER = "AES-GCM";
const KEY_BYTES = 16;
const IV_BYTES = 12;
const DELETE_TOKEN_BYTES = 32;

/** The Board is too large to share: its copy would be refused by the server or by the view. */
export class ShareTooLargeError extends Error {
  constructor() {
    super("This Board is too large to share.");
    this.name = "ShareTooLargeError";
  }
}

export interface EncryptedCopy {
  /** The IV, then the compressed copy encrypted: what the server is sent, in base64url. */
  readonly encryptedCopy: string;
  /** What decrypts it, in base64url. It goes only in the link, after `#`, and never to the server. */
  readonly key: string;
}

/** Compresses and encrypts a copy with a new key. It throws a `ShareTooLargeError` on one over a limit. */
export async function encryptCopy(copy: SharedCopy): Promise<EncryptedCopy> {
  const json = new TextEncoder().encode(JSON.stringify(copy));
  if (json.length > MAX_COPY_BYTES) throw new ShareTooLargeError();
  const compressed = await new Response(
    new Blob([json]).stream().pipeThrough(new CompressionStream(COMPRESSION)),
  ).arrayBuffer();
  const key = crypto.getRandomValues(new Uint8Array(KEY_BYTES));
  const iv = crypto.getRandomValues(new Uint8Array(IV_BYTES));
  const encrypted = await crypto.subtle.encrypt(
    { name: CIPHER, iv },
    await crypto.subtle.importKey("raw", key, CIPHER, false, ["encrypt"]),
    compressed,
  );
  const bytes = new Uint8Array(IV_BYTES + encrypted.byteLength);
  bytes.set(iv);
  bytes.set(new Uint8Array(encrypted), IV_BYTES);
  if (bytes.length > MAX_ENCRYPTED_COPY_BYTES) throw new ShareTooLargeError();
  return { encryptedCopy: toBase64Url(bytes), key: toBase64Url(key) };
}

/**
 * The copy that `encryptCopy` encrypted, checked against the format. It throws a `SharedCopyError` whatever
 * is wrong: the key, the bytes, the size or what they hold.
 */
export async function decryptCopy({
  encryptedCopy,
  key,
}: EncryptedCopy): Promise<SharedCopy> {
  let data: unknown;
  try {
    const keyBytes = fromBase64Url(key);
    // AES would take a longer key too, which no link has.
    if (keyBytes.length !== KEY_BYTES) throw new SharedCopyError();
    const bytes = fromBase64Url(encryptedCopy);
    const compressed = await crypto.subtle.decrypt(
      { name: CIPHER, iv: bytes.subarray(0, IV_BYTES) },
      await crypto.subtle.importKey("raw", keyBytes, CIPHER, false, [
        "decrypt",
      ]),
      bytes.subarray(IV_BYTES),
    );
    data = JSON.parse(await decompress(compressed));
  } catch {
    throw new SharedCopyError();
  }
  return readSharedCopy(data);
}

/** Decompresses text, and stops as soon as it passes `MAX_COPY_BYTES`: a small copy can hold gigabytes. */
async function decompress(compressed: ArrayBuffer): Promise<string> {
  const decoder = new TextDecoder("utf-8", { fatal: true });
  let size = 0;
  let text = "";
  const stream = new Blob([compressed])
    .stream()
    .pipeThrough(new DecompressionStream(COMPRESSION));
  // Not `for await`, which Safari's streams lack.
  const reader = stream.getReader();
  for (;;) {
    const { done, value } = await reader.read();
    if (done) return text + decoder.decode();
    size += value.length;
    if (size > MAX_COPY_BYTES) {
      await reader.cancel();
      throw new SharedCopyError();
    }
    text += decoder.decode(value, { stream: true });
  }
}

/** The address of a Share link: its key is after `#`, which a browser never sends (§13.2.2). */
export function shareLinkUrl(origin: string, id: string, key: string): string {
  return `${origin}${SHARE_PAGE_PATH}/${id}#${key}`;
}

/**
 * A Share link with its key, also with a query that another site added, or text stuck to its end. The lengths of
 * the id and the key tell it from other sites' addresses.
 */
const SHARE_LINK = new RegExp(
  `^https?://[^/?#]+${SHARE_PAGE_PATH}/[\\w-]{${SHARE_ID_LENGTH}}/?(\\?[^#]*)?#[\\w-]{${Math.ceil((KEY_BYTES * 8) / 6)}}`,
  "i",
);

/** Whether an address is a Share link with its key, which no request may carry (§13.2.2). */
export const isShareLinkUrl = (url: string): boolean => SHARE_LINK.test(url);

/** What proves the right to delete a link (§13.2.3). */
export interface DeleteToken {
  /** Kept only by the browser that made the link. */
  readonly token: string;
  /** Its SHA-256 in lowercase hex, which the server is sent when the link is made. */
  readonly hash: string;
}

export async function newDeleteToken(): Promise<DeleteToken> {
  const token = toBase64Url(
    crypto.getRandomValues(new Uint8Array(DELETE_TOKEN_BYTES)),
  );
  const hash = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(token),
  );
  return {
    token,
    hash: Array.from(new Uint8Array(hash), (byte) =>
      byte.toString(16).padStart(2, "0"),
    ).join(""),
  };
}
