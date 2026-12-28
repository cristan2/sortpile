import {
  FLICK_MIN_SPEED_PX_PER_MS,
  FLICK_SIDEWAYS_RATIO,
  FLICK_WINDOW_MS,
} from "./constants.ts";
import type { Point } from "./geometry.ts";
import type { Side } from "./types.ts";

/** Where a finger was, and when, in ms. */
export interface Sample extends Point {
  readonly time: number;
}

/** The last of `trail` that is at least `FLICK_WINDOW_MS` old, where the finger was when the window began. */
function windowStart(trail: readonly Sample[], now: number): number {
  return Math.max(
    0,
    trail.findLastIndex(({ time }) => time <= now - FLICK_WINDOW_MS),
  );
}

/** Adds a sample to a finger's trail, less what is too old to matter any more. */
export function extendTrail(
  trail: readonly Sample[],
  sample: Sample,
): readonly Sample[] {
  return [...trail.slice(windowStart(trail, sample.time)), sample];
}

/** How far a finger has moved in the last `FLICK_WINDOW_MS`. One that rests sends no moves, so `now` tells. */
export function recentTravel(trail: readonly Sample[], now: number): Point {
  const from = trail[windowStart(trail, now)];
  const to = trail.at(-1);
  return from === undefined || to === undefined
    ? { x: 0, y: 0 }
    : { x: to.x - from.x, y: to.y - from.y };
}

/**
 * The side a finger flicked to when it let go at `released`, or null when it didn't flick (§8.11): it was
 * still fast, and moved mostly sideways. A drag that slows down before the release is a drop.
 */
export function flickSide(
  trail: readonly Sample[],
  released: number,
): Side | null {
  const { x, y } = recentTravel(trail, released);
  const sideways = Math.abs(x);
  if (
    sideways < FLICK_MIN_SPEED_PX_PER_MS * FLICK_WINDOW_MS ||
    sideways < FLICK_SIDEWAYS_RATIO * Math.abs(y)
  )
    return null;
  return x < 0 ? "left" : "right";
}
