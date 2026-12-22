import type { Locator, Page } from "@playwright/test";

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

/** Real touch input, which Playwright's own touchscreen offers only as taps. For a page with `hasTouch`. */
export async function touch(page: Page) {
  const cdp = await page.context().newCDPSession(page);
  const send = (type: "touchStart" | "touchMove" | "touchEnd", x = 0, y = 0) =>
    cdp.send("Input.dispatchTouchEvent", {
      type,
      touchPoints: type === "touchEnd" ? [] : [{ x, y }],
    });
  return {
    /** Puts a finger down on an element, optionally rests it, and slides it onto a spot of another. */
    async slide(
      from: Locator,
      to: Locator,
      spot: Spot,
      restMs: number,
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
      await send("touchEnd");
    },
  };
}
