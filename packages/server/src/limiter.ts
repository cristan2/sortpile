// Counting how many requests each person makes (SPEC §12.8). It knows nothing of HTTP: what a request is,
// and who made it, are its caller's to say.

/** Most API requests one person may make in a window *(default, §12.8)*. */
export const MAX_API_REQUESTS = 120;
/** Most attempts to sign in from one client address in a window *(default, §12.8)*. */
export const MAX_SIGN_IN_ATTEMPTS = 10;
/** How long a window lasts, from the person's first request in it: 1 minute. */
export const REQUEST_WINDOW_MS = 60 * 1000;
/** Most Share links one person may make in `NEW_SHARE_WINDOW_MS` *(default, §13.3.6)*. */
export const MAX_NEW_SHARES = 20;
/** Most reads and deletions of Share links from one client address in a window *(default, §13.3.6)*. */
export const MAX_OPEN_SHARE_REQUESTS = 120;
/** The window of `MAX_NEW_SHARES`: 1 hour. */
export const NEW_SHARE_WINDOW_MS = 60 * 60 * 1000;

export interface RequestLimiterOptions<R> {
  /** Names the person who made a request. Requests with the same name share one count. */
  readonly person: (request: R) => string;
  /** Most requests in a window. */
  readonly maxRequests?: number;
  readonly windowMs?: number;
  /** The clock in milliseconds, replaceable in tests. The default never goes back. */
  readonly now?: () => number;
}

interface Window {
  readonly endsAt: number;
  requests: number;
}

/**
 * Counts each person's requests in memory, a window at a time. A window starts with a person's first
 * request, and the next request after it ends starts another.
 */
export class RequestLimiter<R> {
  readonly #person: (request: R) => string;
  readonly #maxRequests: number;
  readonly #windowMs: number;
  readonly #now: () => number;
  /** In the order the windows end: all last as long, and a person's next one is added anew. */
  readonly #windows = new Map<string, Window>();

  constructor(options: RequestLimiterOptions<R>) {
    this.#person = options.person;
    this.#maxRequests = options.maxRequests ?? MAX_API_REQUESTS;
    this.#windowMs = options.windowMs ?? REQUEST_WINDOW_MS;
    this.#now = options.now ?? (() => performance.now());
  }

  /** Counts `request`. Undefined when it may go on, or how many milliseconds until its person may ask again. */
  count(request: R): number | undefined {
    const now = this.#now();
    const person = this.#person(request);
    const waitMs = this.#waitMs(person, now);
    if (waitMs !== undefined) return waitMs;
    const window = this.#windows.get(person);
    if (window === undefined)
      this.#windows.set(person, { endsAt: now + this.#windowMs, requests: 1 });
    else window.requests++;
    return undefined;
  }

  /** What `count` would answer, without counting: for a request that counts only once it succeeds. */
  waitMs(request: R): number | undefined {
    return this.#waitMs(this.#person(request), this.#now());
  }

  #waitMs(person: string, now: number): number | undefined {
    this.#forgetEnded(now);
    const window = this.#windows.get(person);
    return window !== undefined && window.requests >= this.#maxRequests
      ? window.endsAt - now
      : undefined;
  }

  /** How many people are remembered: those whose window hasn't been seen to end. */
  get size(): number {
    return this.#windows.size;
  }

  #forgetEnded(now: number): void {
    for (const [person, window] of this.#windows) {
      if (window.endsAt > now) return;
      this.#windows.delete(person);
    }
  }
}
