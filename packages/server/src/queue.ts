// One queue per provider, with a concurrency limit and a minimum interval between starts (SPEC §12.4).

export interface QueueLimits {
  /** Most tasks running at once. */
  readonly concurrency: number;
  /** Least time, in milliseconds, between the starts of two tasks. 0 for no limit. */
  readonly minIntervalMs: number;
}

/** The defaults of SPEC §12.4. Steam batches 200 appids per request, so it needs no interval of its own. */
export const PROVIDER_LIMITS = {
  steam: { concurrency: 1, minIntervalMs: 0 },
  igdb: { concurrency: 4, minIntervalMs: 250 },
  tmdb: { concurrency: 20, minIntervalMs: 50 },
  generic: { concurrency: 4, minIntervalMs: 0 },
} as const satisfies Record<string, QueueLimits>;

export type ProviderName = keyof typeof PROVIDER_LIMITS;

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
    this.#limits = limits;
    this.#now = now;
  }

  /** Runs `task` when the limits allow. Resolves or rejects as the task does. */
  run<T>(task: () => Promise<T>): Promise<T> {
    return new Promise<T>((resolve, reject) => {
      this.#waiting.push(() => {
        this.#running++;
        // The executor turns a synchronous throw into a rejection, so the slot is still freed.
        new Promise<T>((settle) => settle(task()))
          .then(resolve, reject)
          .finally(() => {
            this.#running--;
            this.#pump();
          });
      });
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

  for(provider: ProviderName): ProviderQueue {
    let queue = this.#queues.get(provider);
    if (queue === undefined) {
      queue = new ProviderQueue(PROVIDER_LIMITS[provider]);
      this.#queues.set(provider, queue);
    }
    return queue;
  }
}
