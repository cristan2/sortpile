import { createHash, timingSafeEqual } from "node:crypto";

/** Whether `given` is `secret`, compared in constant time: by their hashes, so not even the length shows. */
export function isSecret(given: string | undefined, secret: string): boolean {
  if (given === undefined) return false;
  const hash = (text: string) => createHash("sha256").update(text).digest();
  return timingSafeEqual(hash(given), hash(secret));
}
