// What several of the server's routes and jobs answer or log the same way.
import type { ApiErrorResponse } from "@sortpile/core";
import type { Context } from "hono";

const MS_PER_SECOND = 1000;

/**
 * An unexpected error as the log keeps it: its name and where it was thrown. Never its message or its
 * fields, which may quote a URL, a profile or a piece of an answer (§12.6, ADR 0002).
 */
export function loggedError(error: unknown): string {
  if (!(error instanceof Error)) return "unknown error";
  // The stack starts with the message, whose own lines may look like frames.
  const stack = error.stack ?? "";
  const messageAt = stack.indexOf(error.message);
  const frames = stack
    .slice(messageAt < 0 ? 0 : messageAt + error.message.length)
    .split("\n")
    .filter((line) => /^\s+at /.test(line));
  return [error.name, ...frames].join("\n");
}

/** Answers 429 with when to ask again. `error` is the message, given the wait in whole seconds. */
export function tooManyRequests(
  c: Context,
  waitMs: number,
  error = (seconds: number) =>
    `Too many requests in a short time. Try again in ${seconds} ${seconds === 1 ? "second" : "seconds"}.`,
) {
  const seconds = Math.ceil(waitMs / MS_PER_SECOND);
  c.header("retry-after", String(seconds));
  return c.json<ApiErrorResponse>({ error: error(seconds) }, 429);
}
