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
  /**
   * Set by a provider that puts each request it makes on its queue itself (Open Library, whose batch may
   * take several): the endpoint then calls `fetchMany` at once, since a task waiting for another on the same
   * queue would never end.
   */
  readonly queuesRequests?: true;
  /** Most keys in one `fetchMany` call. */
  readonly maxBatch: number;
  /** Whether this provider fetches previews for `key`, a normalized key (§5.2). */
  handles(key: string): boolean;
  /**
   * Set by a provider whose answers depend on the Store country (Steam, §5.7.2): the country it fetches
   * for, given the request's (missing when the request sent none). Its entries are cached per country
   * (§12.3), so two countries never share a Price.
   */
  countryFor?(requested: string | undefined): string;
  /**
   * The preview, or why there is none, for each of `keys`. A key missing from the result counts as a
   * failure. Should not throw: a throw fails the whole batch.
   *
   * A provider fetches from the key alone, never from the URL a user sent: every URL with that key
   * shares one cache entry, so whatever a URL adds beyond its key must not change what is fetched.
   *
   * An error's message is cached and returned to the web app, so it must never contain a secret.
   *
   * `country` is what `countryFor` gave, and undefined for a provider without it.
   */
  fetchMany(
    keys: readonly string[],
    country?: string,
  ): Promise<ReadonlyMap<string, FetchedPreview | Error>>;
}
