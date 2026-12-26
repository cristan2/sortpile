import { SessionEndedError } from "../access/access.ts";
import { Pause, TooManyRequestsError } from "../rateLimit.ts";

/** How long a query waits before it is asked again, after a `retryLater` answer or a failed request (SPEC §12.2). */
export const RETRY_DELAY_MS = 30_000;
/** How many times a query is asked again after that, in one session (SPEC §12.2). */
export const MAX_RETRIES = 3;

export interface BatchAskerOptions {
  /** How long a query waits before it is asked again. */
  readonly retryDelayMs?: number;
  /** Most times a query is asked again. */
  readonly maxRetries?: number;
  /** Most queries in one request. */
  readonly batchSize?: number;
  /** Most requests under way at once. */
  readonly maxParallel?: number;
}

export interface BatchAskerDeps<Q, A> {
  /** Asks the server, one answer per query in order; rejects when the request fails as a whole. */
  readonly fetch: (
    queries: readonly Q[],
  ) => Promise<readonly (A | undefined)[]>;
  /** Whether an answer says to ask again later (`retryLater`). */
  readonly isLater: (answer: A) => boolean;
  /** Given what a request answered, by key, once those queries no longer wait. Undefined for one it left out. */
  readonly settle: (answers: ReadonlyMap<string, A | undefined>) => void;
  /** What is asked for, in words, for the console. */
  readonly what: string;
  /**
   * Called when the set of waiting queries may have changed: after a request settles, when a retry is
   * queued again, and when the asker stops.
   */
  readonly onchange?: (() => void) | undefined;
}

interface Queued<Q> {
  readonly key: string;
  readonly query: Q;
}

/**
 * Asks the server about queries in batches, with a cap on requests under way, and never retrying in a loop
 * (§12.2):
 *
 * - a query marked `retryLater` is asked again straight away, but only while each request brings
 *   something; when one brought nothing, and when a request fails as a whole, its queries are asked again
 *   after a pause, up to a few times. After the last try they no longer wait, so they can be added again;
 * - a request the server refused because this person made too many (§12.8) isn't a failure: it is sent
 *   again once the wait it asked for is over, and nothing is sent before;
 * - a request refused because the session has ended (§7.10) stops the asker: nothing failed, and
 *   nothing more is asked until the page is loaded again.
 */
export class BatchAsker<Q, A> {
  readonly #deps: BatchAskerDeps<Q, A>;
  readonly #batchSize: number;
  readonly #maxParallel: number;
  readonly #retryDelayMs: number;
  readonly #maxRetries: number;
  /** Times each query has been asked again after a pause, by key. */
  readonly #retries = new Map<string, number>();
  /** Timers of the batches waiting to be asked again. */
  readonly #retryTimers = new Set<ReturnType<typeof setTimeout>>();

  /** Queries waiting for a request, in order. */
  #queue: Queued<Q>[] = [];
  /** Keys queued, in a request now, or waiting to be asked again. */
  readonly #pending = new Set<string>();
  #running = 0;
  #stopped = false;
  readonly #pause = new Pause(() => this.pump());
  #idle: (() => void)[] = [];

  constructor(
    deps: BatchAskerDeps<Q, A>,
    options: BatchAskerOptions & {
      readonly batchSize: number;
      readonly maxParallel: number;
    },
  ) {
    this.#deps = deps;
    this.#batchSize = options.batchSize;
    this.#maxParallel = options.maxParallel;
    this.#retryDelayMs = options.retryDelayMs ?? RETRY_DELAY_MS;
    this.#maxRetries = options.maxRetries ?? MAX_RETRIES;
  }

  /** Queues a query, unless it waits already or the asker has stopped. `pump` sends what is queued. */
  add(key: string, query: Q): void {
    if (this.#stopped || this.#pending.has(key)) return;
    this.#pending.add(key);
    this.#queue.push({ key, query });
  }

  /**
   * Whether a query is queued, in a request now, or waiting to be asked again. An answered one, one whose
   * last try is spent, and every one after `stop()` isn't waiting.
   */
  isWaiting(key: string): boolean {
    return this.#pending.has(key);
  }

  /** Sends what is queued, as far as the cap on requests allows. */
  pump(): void {
    if (this.#stopped || this.#pause.active) return;
    while (this.#running < this.#maxParallel && this.#queue.length > 0) {
      const batch = this.#queue.splice(0, this.#batchSize);
      this.#running++;
      void this.#request(batch).finally(() => {
        this.#running--;
        this.#deps.onchange?.();
        this.pump();
        this.#settleIdle();
      });
    }
  }

  /** Resolves once no request is under way or queued. */
  whenIdle(): Promise<void> {
    if (this.#running === 0 && this.#queue.length === 0)
      return Promise.resolve();
    return new Promise((resolve) => this.#idle.push(resolve));
  }

  /** Asks for nothing more, as long as this asker lives: what waits is dropped, unanswered. */
  stop(): void {
    this.#stopped = true;
    this.#queue = [];
    this.#pending.clear();
    for (const timer of this.#retryTimers) clearTimeout(timer);
    this.#retryTimers.clear();
    this.#retries.clear();
    this.#deps.onchange?.();
    this.#settleIdle();
  }

  #settleIdle(): void {
    if (this.#running > 0 || this.#queue.length > 0) return;
    const waiting = this.#idle;
    this.#idle = [];
    for (const resolve of waiting) resolve();
  }

  /**
   * Asks the batch again after the pause, but for the queries with no tries left, which stop waiting. The
   * others stay pending meanwhile, so they aren't queued twice.
   */
  #retryLater(batch: readonly Queued<Q>[]): void {
    const again: Queued<Q>[] = [];
    for (const queued of batch) {
      const tries = this.#retries.get(queued.key) ?? 0;
      if (tries < this.#maxRetries) {
        this.#retries.set(queued.key, tries + 1);
        again.push(queued);
      } else {
        this.#retries.delete(queued.key);
        this.#pending.delete(queued.key);
      }
    }
    if (again.length === 0) return;
    const timer = setTimeout(() => {
      this.#retryTimers.delete(timer);
      if (this.#stopped) return;
      this.#queue.push(...again);
      this.pump();
      this.#deps.onchange?.();
    }, this.#retryDelayMs);
    this.#retryTimers.add(timer);
  }

  async #request(batch: readonly Queued<Q>[]): Promise<void> {
    let answers: readonly (A | undefined)[];
    try {
      answers = await this.#deps.fetch(batch.map((queued) => queued.query));
    } catch (error) {
      if (error instanceof SessionEndedError) {
        this.stop();
        return;
      }
      // Stopped meanwhile by another request: put back, the batch would wait for ever.
      if (this.#stopped) return;
      if (error instanceof TooManyRequestsError) {
        this.#queue.unshift(...batch);
        this.#pause.start(error.waitMs);
        return;
      }
      console.warn(`sortpile could not look up ${this.#deps.what}.`, error);
      this.#retryLater(batch);
      return;
    }
    const answered = new Map<string, A | undefined>();
    const later: Queued<Q>[] = [];
    batch.forEach((queued, index) => {
      const answer = answers[index];
      if (answer !== undefined && this.#deps.isLater(answer)) {
        later.push(queued);
        return;
      }
      answered.set(queued.key, answer);
      this.#retries.delete(queued.key);
      this.#pending.delete(queued.key);
    });
    if (answered.size > 0) this.#deps.settle(answered);
    if (later.length === 0 || this.#stopped) return;
    // Still pending: asked again ahead of the queries that haven't been asked yet.
    if (answered.size > 0) this.#queue.unshift(...later);
    else this.#retryLater(later);
  }
}
