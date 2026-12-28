import type { Locator, Page } from "@playwright/test";
import { FLICK_WINDOW_MS } from "../src/drag/constants.ts";

/** Where on an element the pointer goes: its upper quarter (before it), its lower quarter (after it), or its middle. */
export type Spot = "before" | "after" | "middle";

/** For a horizontal row of elements, such as Lists, "before" and "after" are its left and right quarters. */
export type Direction = "vertical" | "horizontal";

/** Moves the mouse in small steps, so the page sees a stream of pointer moves as from a real hand. */
const STEPS = 12;

export async function pointAt(
  target: Locator,
  spot: Spot = "middle",
  direction: Direction = "vertical",
): Promise<{ x: number; y: number }> {
  const box = await target.boundingBox();
  if (box === null) throw new Error("The drag target is not visible.");
  const share = spot === "before" ? 0.25 : spot === "after" ? 0.75 : 0.5;
  return direction === "vertical"
    ? { x: box.x + box.width / 2, y: box.y + box.height * share }
    : { x: box.x + box.width * share, y: box.y + box.height / 2 };
}

/** Presses on an element and moves past the drag threshold, so a drag is in progress. */
export async function startDrag(page: Page, source: Locator): Promise<void> {
  const { x, y } = await pointAt(source);
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + 10, y + 10, { steps: 4 });
}

export async function moveTo(
  page: Page,
  target: Locator,
  spot: Spot = "middle",
  direction: Direction = "vertical",
): Promise<void> {
  const { x, y } = await pointAt(target, spot, direction);
  await page.mouse.move(x, y, { steps: STEPS });
}

/** Drags an element onto a spot of another one and lets go. */
export async function dragTo(
  page: Page,
  source: Locator,
  target: Locator,
  spot: Spot = "middle",
  direction: Direction = "vertical",
): Promise<void> {
  await startDrag(page, source);
  await moveTo(page, target, spot, direction);
  await page.mouse.up();
}

/** How far a flick goes, in how many moves, this long apart. From a phone's middle it ends by the edge. */
const FLICK_PX = 160;
const FLICK_STEPS = 8;
const FLICK_STEP_MS = 10;

/** Real touch input, which Playwright's own touchscreen offers only as taps. For a page with `hasTouch`. */
export async function touch(page: Page) {
  const cdp = await page.context().newCDPSession(page);
  /** `time` is when it happened, in ms since the epoch, for a gesture whose speed matters: default now. */
  const send = (
    type: "touchStart" | "touchMove" | "touchEnd",
    x = 0,
    y = 0,
    time?: number,
  ) =>
    cdp.send("Input.dispatchTouchEvent", {
      type,
      touchPoints: type === "touchEnd" ? [] : [{ x, y }],
      ...(time === undefined ? {} : { timestamp: time / 1000 }),
    });
  return {
    /**
     * Puts a finger down on an element, optionally rests it, and slides it onto a spot of another. One that
     * rested first lets go as if it had stopped a moment before, so that it drops what it drags rather than
     * flick it. `pauseMs` really waits there, long enough for an auto-scroll.
     */
    async slide(
      from: Locator,
      to: Locator,
      spot: Spot,
      restMs: number,
      pauseMs = 0,
    ): Promise<void> {
      const start = await pointAt(from);
      const end = await pointAt(to, spot);
      await send("touchStart", start.x, start.y);
      if (restMs > 0) await page.waitForTimeout(restMs);
      for (let i = 1; i <= STEPS; i += 1) {
        await send(
          "touchMove",
          start.x + ((end.x - start.x) * i) / STEPS,
          start.y + ((end.y - start.y) * i) / STEPS,
        );
      }
      if (pauseMs > 0) await page.waitForTimeout(pauseMs);
      const stopped = restMs > 0 ? 2 * FLICK_WINDOW_MS : 0;
      await send("touchEnd", 0, 0, Date.now() + stopped);
    },
    /** Rests a finger on an element and lifts it. */
    async tap(on: Locator, restMs: number): Promise<void> {
      const { x, y } = await pointAt(on);
      await send("touchStart", x, y);
      await page.waitForTimeout(restMs);
      await send("touchEnd");
    },
    /** Rests a finger on an element, unless `restMs` is 0, then flicks it sideways. */
    async flick(
      from: Locator,
      side: "left" | "right",
      restMs: number,
    ): Promise<void> {
      const { x, y } = await pointAt(from);
      await send("touchStart", x, y);
      if (restMs > 0) await page.waitForTimeout(restMs);
      // Each event says when it happened, so that a busy machine doesn't slow the finger down.
      const start = Date.now();
      const step = (side === "left" ? -1 : 1) * (FLICK_PX / FLICK_STEPS);
      const sent: Promise<unknown>[] = [];
      for (let i = 1; i <= FLICK_STEPS; i += 1)
        sent.push(
          send(
            "touchMove",
            Math.max(1, x + step * i),
            y,
            start + i * FLICK_STEP_MS,
          ),
        );
      const end = start + (FLICK_STEPS + 1) * FLICK_STEP_MS;
      sent.push(send("touchEnd", 0, 0, end));
      await Promise.all(sent);
    },
  };
}
