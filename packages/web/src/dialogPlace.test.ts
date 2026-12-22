import { describe, expect, it } from "vitest";
import { DIALOG_GAP_PX as GAP, leftBeside } from "./dialogPlace.ts";

describe("leftBeside", () => {
  // A dialog 400 px wide in a window of 1400 is centred from 500 to 900.
  const place = (left: number, right: number) =>
    leftBeside({ left, right }, 400, 1400);

  it("leaves the dialog centred when it covers nothing", () => {
    expect(place(100, 500)).toBeUndefined();
    expect(place(900, 1200)).toBeUndefined();
  });

  it("takes the side nearer the middle", () => {
    expect(place(300, 600)).toBe(600 + GAP);
    expect(place(800, 1100)).toBe(800 - GAP - 400);
  });

  it("takes the other side when that one has no room, and none when neither has", () => {
    expect(leftBeside({ left: 450, right: 720 }, 400, 1100)).toBe(
      450 - GAP - 400,
    );
    expect(leftBeside({ left: 100, right: 500 }, 400, 700)).toBeUndefined();
  });
});
