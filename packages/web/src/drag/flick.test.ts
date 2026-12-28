import { describe, expect, it } from "vitest";
import {
  FLICK_MIN_SPEED_PX_PER_MS,
  FLICK_SIDEWAYS_RATIO,
  FLICK_WINDOW_MS,
} from "./constants.ts";
import { extendTrail, flickSide, recentTravel, type Sample } from "./flick.ts";

/** The least a flick goes sideways within the window. */
const LEAST_PX = FLICK_MIN_SPEED_PX_PER_MS * FLICK_WINDOW_MS;

const at = (time: number, x: number, y = 0): Sample => ({ x, y, time });

/** The trail of a finger that was at each of these. */
const trailOf = (...samples: Sample[]) =>
  samples.reduce<readonly Sample[]>(extendTrail, []);

describe("flickSide", () => {
  it("recognises a fast sideways release, either way", () => {
    const right = trailOf(at(0, 0), at(200, 30), at(216, 60), at(232, 90));
    expect(flickSide(right, 240)).toBe("right");
    const left = trailOf(at(0, 0), at(200, -30), at(216, -60), at(232, -90));
    expect(flickSide(left, 240)).toBe("left");
  });

  it("needs the least speed over the window", () => {
    const over = (px: number) =>
      flickSide(trailOf(at(0, 0), at(FLICK_WINDOW_MS, px)), FLICK_WINDOW_MS);
    expect(over(LEAST_PX)).toBe("right");
    expect(over(LEAST_PX - 1)).toBeNull();
  });

  it("takes a drag that slows down before the release for a drop", () => {
    const slowing = trailOf(
      at(0, 0),
      at(50, 150),
      at(100, 270),
      at(150, 290),
      at(200, 296),
    );
    expect(flickSide(slowing, 208)).toBeNull();
    // Stopped: a finger that rests sends no more moves.
    const stopped = trailOf(at(0, 0), at(50, 150), at(100, 300));
    expect(flickSide(stopped, 100 + FLICK_WINDOW_MS)).toBeNull();
  });

  it("goes by the last moves, not by the way there", () => {
    const turned = trailOf(
      at(0, 0),
      at(100, 200),
      at(200, 300),
      at(240, 260),
      at(280, 200),
    );
    expect(flickSide(turned, 285)).toBe("left");
  });

  it("must go mostly sideways", () => {
    const x = LEAST_PX * 2;
    const steepest = x / FLICK_SIDEWAYS_RATIO;
    const with_ = (y: number) => flickSide(trailOf(at(0, 0), at(40, x, y)), 45);
    expect(with_(steepest)).toBe("right");
    expect(with_(-steepest - 1)).toBeNull();
    expect(with_(300)).toBeNull();
  });

  it("is null with no moves", () => {
    expect(flickSide([], 100)).toBeNull();
    expect(flickSide([at(0, 5)], 10)).toBeNull();
  });
});

describe("the trail", () => {
  it("keeps where the finger was as the window began, and drops what is older", () => {
    const trail = trailOf(at(0, 0), at(10, 5), at(20, 10), at(300, 12));
    expect(trail).toEqual([at(20, 10), at(300, 12)]);
    expect(recentTravel(trail, 300)).toEqual({ x: 2, y: 0 });
  });
});
