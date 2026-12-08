// What a metadata provider offers the previews endpoint (SPEC §5.3, §12.2).
import type { FetchedPreview } from "@sortpile/core";
import type { ProviderName } from "../queue.ts";

/**
 * A metadata provider. Batching providers (Steam) and one-page-at-a-time providers (generic) share
 * this shape: the endpoint hands each one batches of at most `maxBatch` keys, one queue task per batch.
 */
export interface Provider {
  /** Also names the provider's queue. */
  readonly name: ProviderName;
  /** Most keys in one `fetchMany` call. */
  readonly maxBatch: number;
  /** Whether this provider fetches previews for `key`, a normalized key (§5.2). */
  handles(key: string): boolean;
  /**
   * The preview, or why there is none, for each of `keys`. A key missing from the result counts as a
   * failure. Should not throw: a throw fails the whole batch.
   *
   * A provider fetches from the key alone, never from the URL a user sent: every URL with that key
   * shares one cache entry, so whatever a URL adds beyond its key must not change what is fetched.
   *
   * An error's message is cached and returned to the web app, so it must never contain a secret.
   */
  fetchMany(
    keys: readonly string[],
  ): Promise<ReadonlyMap<string, FetchedPreview | Error>>;
}
