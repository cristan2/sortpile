import type { Id, Timestamp } from "./types.ts";

/** What `apply` needs from the outside world. Injected, so tests are deterministic. */
export interface Context {
  readonly newId: () => Id;
  readonly now: () => Timestamp;
}

const alphabet =
  "useandom-26T198340PX75pxJACKVERYMINDBUSHWOLF_GQZbfghjklqvwyzrict";

/** Length of a generated id (default): nanoid's own, ~126 bits of randomness. */
export const ID_LENGTH = 21;

/**
 * A nanoid-style id generator over a source of random bytes. Core has no platform APIs (§14.2),
 * so the caller passes one, e.g. `(n) => crypto.getRandomValues(new Uint8Array(n))`.
 */
export function createIdGenerator(
  randomBytes: (count: number) => Uint8Array,
  length: number = ID_LENGTH,
): () => Id {
  return () => {
    let id = "";
    for (const byte of randomBytes(length)) id += alphabet[byte & 63];
    return id;
  };
}

/** Ids `prefix1`, `prefix2`, …: for tests. */
export function sequentialIds(prefix = "id"): () => Id {
  let next = 0;
  return () => `${prefix}${++next}`;
}
