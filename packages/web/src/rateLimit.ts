// Waiting out the server's request limit (SPEC §12.8): what a 429 becomes, and the pause it asks for.

const TOO_MANY_REQUESTS = 429;
const MS_PER_SECOND = 1000;
/** How long to wait when a 429 doesn't say: the length of the server's window. */
export const DEFAULT_WAIT_MS = 60 * MS_PER_SECOND;

/** The server refused a request because this person made too many: ask again after `waitMs`. */
export class TooManyRequestsError extends Error {
  readonly waitMs: number;
  constructor(waitMs: number) {
    super(`Too many requests: wait ${Math.ceil(waitMs / MS_PER_SECOND)} s.`);
    this.name = "TooManyRequestsError";
    this.waitMs = waitMs;
  }
}

/** Throws `TooManyRequestsError` for a 429, with the wait its `Retry-After` gives. */
export function throwIfTooMany(response: Response): void {
  if (response.status !== TOO_MANY_REQUESTS) return;
  const seconds = Number(response.headers.get("retry-after") ?? "");
  throw new TooManyRequestsError(
    seconds > 0 ? seconds * MS_PER_SECOND : DEFAULT_WAIT_MS,
  );
}

/** A pause between requests. Several asked for at once end with the last. */
export class Pause {
  readonly #onend: () => void;
  #endsAt = 0;
  #timer: ReturnType<typeof setTimeout> | undefined;

  /** `onend` is called once the pause is over. */
  constructor(onend: () => void) {
    this.#onend = onend;
  }

  get active(): boolean {
    return this.#timer !== undefined;
  }

  /** Pauses for `ms` from now, unless a pause under way ends later. */
  start(ms: number): void {
    const endsAt = performance.now() + ms;
    if (this.active && endsAt <= this.#endsAt) return;
    clearTimeout(this.#timer);
    this.#endsAt = endsAt;
    this.#timer = setTimeout(() => {
      this.#timer = undefined;
      this.#onend();
    }, ms);
  }
}
