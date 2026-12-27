// One queue per provider, with a concurrency limit and a minimum interval between starts (SPEC §12.4).
import { AsyncResource } from "node:async_hooks";

export interface QueueLimits {
  /** Most tasks running at once. */
  readonly concurrency: number;
  /** Least time, in milliseconds, between the starts of two tasks. 0 for no limit. */
  readonly minIntervalMs: number;
  /** Most tasks waiting to start. One more is refused with `QueueFullError`. No limit when missing. */
  readonly maxWaiting?: number;
}

/**
 * Most generic fetches waiting for a slot. At 4 at a time and up to 5 s each, the last one waits
 * about two minutes; more than that would only hold responses open, so the rest are refused.
 */
export const GENERIC_MAX_WAITING = 100;

/**
 * IsThereAnyDeal's rate limit: 1,000 requests per 5 minutes *(default)* for an account with a verified
 * email (docs/measurements/I6.md §3.2).
 */
export const ITAD_RATE_LIMIT = { requests: 1000, windowMs: 5 * 60 * 1000 };
/**
 * Most IsThereAnyDeal requests one batch of the ITAD provider makes: a title lookup, then one price call
 * per shop (Humble, Fanatical).
 */
export const ITAD_REQUESTS_PER_BATCH = 3;

/** The defaults of SPEC §12.4. Steam batches 200 appids per request, so it needs no interval of its own. */
export const PROVIDER_LIMITS = {
  steam: { concurrency: 1, minIntervalMs: 0 },
  // One batch at a time, spaced so that even batches that all miss the cache stay under the limit.
  itad: {
    concurrency: 1,
    minIntervalMs:
      (ITAD_RATE_LIMIT.windowMs / ITAD_RATE_LIMIT.requests) *
      ITAD_REQUESTS_PER_BATCH,
  },
  // GOG's Prices name no rate limit (measurements/G1.md §4.1): one batch (`GOG_PRICES_BATCH_SIZE`) at a
  // time. The batch's page fetches run inside it, on the generic queue.
  gog: { concurrency: 1, minIntervalMs: 0 },
  igdb: { concurrency: 4, minIntervalMs: 250 },
  tmdb: { concurrency: 20, minIntervalMs: 50 },
  // One query of up to 100 slugs at a time: Wikidata's query service is shared and asks for restraint.
  wikidata: { concurrency: 1, minIntervalMs: 1000 },
  // `boxd.it` short links, one request each: those over `maxWaiting` are refused and asked again.
  letterboxd: { concurrency: 2, minIntervalMs: 250, maxWaiting: 20 },
  // One request at a time (docs/measurements/K1.md): each is a task, whether for a lookup, a preview or
  // a page of a reading log (3 to 11 s). The last one waiting may start minutes later; those over
  // `maxWaiting` are refused and asked again.
  openlibrary: { concurrency: 1, minIntervalMs: 1000, maxWaiting: 30 },
  generic: {
    concurrency: 4,
    minIntervalMs: 0,
    maxWaiting: GENERIC_MAX_WAITING,
  },
} as const satisfies Record<string, QueueLimits>;

export type ProviderName = keyof typeof PROVIDER_LIMITS;

/** A task refused because too many are already waiting. */
export class QueueFullError extends Error {
  constructor() {
    super("Too many tasks are waiting");
    this.name = "QueueFullError";
  }
}

export class ProviderQueue {
  readonly #limits: QueueLimits;
  readonly #now: () => number;
  readonly #waiting: (() => void)[] = [];
  #running = 0;
  #lastStart = Number.NEGATIVE_INFINITY;
  #timer: ReturnType<typeof setTimeout> | undefined;

  /** `now` is the clock in milliseconds, replaceable in tests. */
  constructor(limits: QueueLimits, now: () => number = Date.now) {
    if (!Number.isInteger(limits.concurrency) || limits.concurrency < 1) {
      throw new RangeError("concurrency must be a positive integer");
    }
    if (limits.minIntervalMs < 0) {
      throw new RangeError("minIntervalMs must not be negative");
    }
    if (limits.maxWaiting !== undefined && limits.maxWaiting < 0) {
      throw new RangeError("maxWaiting must not be negative");
    }
    this.#limits = limits;
    this.#now = now;
  }

  /**
   * Runs `task` when the limits allow. Resolves or rejects as the task does, or rejects at once with
   * `QueueFullError` when `maxWaiting` tasks are already waiting.
   */
  run<T>(task: () => Promise<T>): Promise<T> {
    const { maxWaiting } = this.#limits;
    if (maxWaiting !== undefined && this.#waiting.length >= maxWaiting) {
      return Promise.reject(new QueueFullError());
    }
    return new Promise<T>((resolve, reject) => {
      // Bound to the caller's async context: the task runs in it, not in that of whichever task's end
      // starts it. An inspection's recorder (§16.2) then sees only its own tasks.
      this.#waiting.push(
        AsyncResource.bind(() => {
          this.#running++;
          // The executor turns a synchronous throw into a rejection, so the slot is still freed.
          new Promise<T>((settle) => settle(task()))
            .then(resolve, reject)
            .finally(() => {
              this.#running--;
              this.#pump();
            });
        }),
      );
      this.#pump();
    });
  }

  #pump(): void {
    if (this.#timer !== undefined) return; // A start is already scheduled.
    while (
      this.#running < this.#limits.concurrency &&
      this.#waiting.length > 0
    ) {
      const wait = this.#lastStart + this.#limits.minIntervalMs - this.#now();
      if (wait > 0) {
        this.#timer = setTimeout(() => {
          this.#timer = undefined;
          this.#pump();
        }, wait);
        return;
      }
      this.#lastStart = this.#now();
      this.#waiting.shift()?.();
    }
  }
}

/** One queue per provider, made on first use. */
export class ProviderQueues {
  readonly #queues = new Map<ProviderName, ProviderQueue>();
  readonly #limits: Readonly<Record<ProviderName, QueueLimits>>;

  /** `limits` is replaceable in tests. */
  constructor(
    limits: Readonly<Record<ProviderName, QueueLimits>> = PROVIDER_LIMITS,
  ) {
    this.#limits = limits;
  }

  for(provider: ProviderName): ProviderQueue {
    let queue = this.#queues.get(provider);
    if (queue === undefined) {
      queue = new ProviderQueue(this.#limits[provider]);
      this.#queues.set(provider, queue);
    }
    return queue;
  }
}
