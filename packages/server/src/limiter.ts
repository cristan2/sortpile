// Counting how many requests each person makes (SPEC §12.8). It knows nothing of HTTP: what a request is,
// and who made it, are its caller's to say.

/** Most API requests one person may make in a window *(default, §12.8)*. */
export const MAX_API_REQUESTS = 120;
/** Most attempts to sign in from one client address in a window *(default, §12.8)*. */
export const MAX_SIGN_IN_ATTEMPTS = 10;
/** How long a window lasts, from the person's first request in it: 1 minute. */
export const REQUEST_WINDOW_MS = 60 * 1000;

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
    this.#forgetEnded(now);
    const person = this.#person(request);
    let window = this.#windows.get(person);
    if (window === undefined) {
      window = { endsAt: now + this.#windowMs, requests: 0 };
      this.#windows.set(person, window);
    }
    if (window.requests >= this.#maxRequests) return window.endsAt - now;
    window.requests++;
    return undefined;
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
