import { expect, test, type Locator, type Page } from "@playwright/test";
import { dragTo, moveTo, pointAt, startDrag } from "./pointer.ts";

/**
 * User flows of B5: dragging Cards and Lists (SPEC §8). Each test starts with a Board whose List "One"
 * holds Alpha, Bravo and Charlie, and whose List "Two" holds Delta.
 */

const list = (page: Page, title: string) =>
  page.getByRole("region", { name: title, exact: true });
/** A List's Cards, without the drag ghost, which is a copy outside the Lists. */
const cards = (page: Page, title: string) =>
  list(page, title).locator(".cards > .card");
const card = (page: Page, title: string) =>
  page.locator(".cards > .card").filter({ hasText: title });
const titles = (page: Page, title: string) =>
  cards(page, title).locator(".title");
const header = (page: Page, title: string) =>
  list(page, title).locator("header");
const listTitles = (page: Page) => page.getByRole("heading", { level: 2 });
const ghost = (page: Page) => page.locator(".drag-ghost");
const indicator = (page: Page) => page.locator(".drag-indicator");

async function addList(page: Page, title: string): Promise<void> {
  await page.getByRole("button", { name: "+ Add list" }).click();
  const field = page.getByRole("textbox", { name: "New list title" });
  await field.fill(title);
  await field.press("Enter");
  await field.press("Escape");
}

async function addCards(page: Page, listTitle: string, ...names: string[]) {
  const box = page.getByRole("textbox", { name: `Add card to ${listTitle}` });
  for (const name of names) {
    await box.fill(name);
    await box.press("Enter");
  }
  await box.blur();
}

/** How often the Lists have re-rendered, from the app's development-only counter. */
const listRenders = (page: Page) =>
  page.evaluate(
    () =>
      (window as { __sortpileRenders?: Record<string, number> })
        .__sortpileRenders?.["list"] ?? 0,
  );

test.beforeEach(async ({ page }) => {
  await page.goto("/");
  const name = page.getByRole("textbox", { name: "Board name" });
  await name.fill("Games");
  await name.press("Enter");
  await addList(page, "One");
  await addList(page, "Two");
  await addCards(page, "One", "Alpha", "Bravo", "Charlie");
  await addCards(page, "Two", "Delta");
  await expect(titles(page, "One")).toHaveText(["Alpha", "Bravo", "Charlie"]);
});

test("moves a Card within its List, and undoes the move", async ({ page }) => {
  await dragTo(page, card(page, "Charlie"), card(page, "Alpha"), "before");
  await expect(titles(page, "One")).toHaveText(["Charlie", "Alpha", "Bravo"]);
  await expect(list(page, "One").locator(".rank")).toHaveText([
    "#1",
    "#2",
    "#3",
  ]);
  await expect(ghost(page)).toHaveCount(0);

  await page.keyboard.press("Control+z");
  await expect(titles(page, "One")).toHaveText(["Alpha", "Bravo", "Charlie"]);
  await page.keyboard.press("Control+y");
  await expect(titles(page, "One")).toHaveText(["Charlie", "Alpha", "Bravo"]);

  await page.reload();
  await expect(titles(page, "One")).toHaveText(["Charlie", "Alpha", "Bravo"]);
});

test("moves a Card to another List", async ({ page }) => {
  await dragTo(page, card(page, "Alpha"), card(page, "Delta"), "after");
  await expect(titles(page, "One")).toHaveText(["Bravo", "Charlie"]);
  await expect(titles(page, "Two")).toHaveText(["Delta", "Alpha"]);

  // Anywhere on a List counts, such as its add box, below its Cards: the Card lands at the end.
  await dragTo(
    page,
    card(page, "Bravo"),
    list(page, "Two").getByRole("textbox"),
  );
  await expect(titles(page, "Two")).toHaveText(["Delta", "Alpha", "Bravo"]);
});

test("a drop where the Card was makes no operation", async ({ page }) => {
  await dragTo(page, card(page, "Bravo"), card(page, "Bravo"), "after");
  await expect(titles(page, "One")).toHaveText(["Alpha", "Bravo", "Charlie"]);
  // Nothing to undo: the first undo takes back the last Card added.
  await page.keyboard.press("Control+z");
  await expect(titles(page, "Two")).toHaveText([]);
  await expect(titles(page, "One")).toHaveText(["Alpha", "Bravo", "Charlie"]);
});

test("reorders Lists by their headers", async ({ page }) => {
  // Near the left side of One's Column: between Columns (§8.5), so Two's Column goes before it.
  const column = page.locator(".column").filter({ has: list(page, "One") });
  const box = (await column.boundingBox())!;
  await startDrag(page, header(page, "Two"));
  await page.mouse.move(box.x + 8, box.y + 20, { steps: 12 });
  await page.mouse.up();
  await expect(listTitles(page)).toHaveText(["Two", "One"]);
  await expect(page.locator(".column")).toHaveCount(2);
  await page.keyboard.press("Control+z");
  await expect(listTitles(page)).toHaveText(["One", "Two"]);
});

test("Esc cancels a drag, and so does a drop outside every List", async ({
  page,
}) => {
  await startDrag(page, card(page, "Alpha"));
  await moveTo(page, card(page, "Delta"), "after");
  await expect(ghost(page)).toBeVisible();
  await expect(ghost(page)).toHaveCSS("pointer-events", "none");
  await expect(indicator(page)).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(ghost(page)).toHaveCount(0);
  await page.mouse.up();
  await expect(titles(page, "One")).toHaveText(["Alpha", "Bravo", "Charlie"]);
  await expect(titles(page, "Two")).toHaveText(["Delta"]);

  await startDrag(page, card(page, "Alpha"));
  await moveTo(page, page.getByRole("heading", { level: 1 }));
  await expect(indicator(page)).toBeHidden();
  await page.mouse.up();
  await expect(ghost(page)).toHaveCount(0);
  await expect(titles(page, "One")).toHaveText(["Alpha", "Bravo", "Charlie"]);
});

test("a drag re-renders no List until the drop", async ({ page }) => {
  const before = await listRenders(page);
  await startDrag(page, card(page, "Alpha"));
  await moveTo(page, card(page, "Delta"), "before");
  await moveTo(page, card(page, "Charlie"), "after");
  await moveTo(page, card(page, "Delta"), "after");
  expect(await listRenders(page)).toBe(before);
  await page.mouse.up();
  await expect(titles(page, "Two")).toHaveText(["Delta", "Alpha"]);
  expect(await listRenders(page)).toBeGreaterThan(before);
});

test("a click and a double-click on a Card still work", async ({ page }) => {
  await card(page, "Bravo").locator(".title").dblclick();
  await expect(page.getByRole("dialog")).toBeVisible();
});

test("a Card dropped among Cards a search hides lands next to the ones shown", async ({
  page,
}) => {
  // "l" hides Bravo.
  await page.getByRole("searchbox", { name: "Search cards" }).fill("l");
  await expect(titles(page, "One")).toHaveText(["Alpha", "Charlie"]);
  await dragTo(page, card(page, "Delta"), card(page, "Charlie"), "before");
  await page.getByRole("searchbox", { name: "Search cards" }).fill("");
  await expect(titles(page, "One")).toHaveText([
    "Alpha",
    "Bravo",
    "Delta",
    "Charlie",
  ]);
});

test("auto-scrolls the Board near its edge, and still drops in the right place", async ({
  page,
}) => {
  // Wide enough that the last List shows whole once the Board has scrolled to its end: a drop goes only
  // where a List shows, never on a part scrolled out of view under the Piles panel (§8.7).
  await page.setViewportSize({ width: 1100, height: 600 });
  for (const title of ["Three", "Four", "Five"]) await addList(page, title);
  await addCards(page, "Five", "Echo");
  const board = page.locator(".board");
  // Adding a List scrolled the Board to its end.
  await board.evaluate((el) => (el.scrollLeft = 0));

  await startDrag(page, card(page, "Alpha"));
  const box = (await board.boundingBox())!;
  const y = box.y + box.height / 3;
  await page.mouse.move(box.x + box.width - 5, y, { steps: 6 });
  await expect
    .poll(() =>
      board.evaluate(
        (el) => el.scrollLeft >= el.scrollWidth - el.clientWidth - 1,
      ),
    )
    .toBe(true);
  await moveTo(page, card(page, "Echo"), "after");
  await page.mouse.up();
  await expect(titles(page, "Five")).toHaveText(["Echo", "Alpha"]);
});

test("auto-scrolls a List's Cards near its bottom edge", async ({ page }) => {
  await page.setViewportSize({ width: 1000, height: 420 });
  const more = Array.from({ length: 12 }, (_, i) => `Card ${i + 1}`);
  await addCards(page, "One", ...more);
  const scroller = list(page, "One").locator(".scroller");
  // Adding scrolled the List to its end.
  await scroller.evaluate((el) => (el.scrollTop = 0));

  await startDrag(page, card(page, "Delta"));
  const box = (await scroller.boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + box.height - 5, {
    steps: 8,
  });
  await expect
    .poll(() =>
      scroller.evaluate(
        (el) => el.scrollTop >= el.scrollHeight - el.clientHeight - 1,
      ),
    )
    .toBe(true);
  await moveTo(page, card(page, "Card 12"), "after");
  await page.mouse.up();
  await expect(titles(page, "One").last()).toHaveText("Delta");
});

test("Alt+arrows on a List's header reorder Lists from the keyboard", async ({
  page,
}) => {
  const two = list(page, "Two").getByRole("button", {
    name: "Two",
    exact: true,
  });
  await two.focus();
  await page.keyboard.press("Alt+ArrowLeft");
  await expect(listTitles(page)).toHaveText(["Two", "One"]);
  await expect(two).toBeFocused();
  // Already first: nothing moves.
  await page.keyboard.press("Alt+ArrowLeft");
  await page.keyboard.press("Alt+ArrowRight");
  await expect(listTitles(page)).toHaveText(["One", "Two"]);
  await page.keyboard.press("Control+z");
  await expect(listTitles(page)).toHaveText(["Two", "One"]);
});

test.describe("on a touch screen", () => {
  test.use({ hasTouch: true });

  /** Real touch input, which Playwright's own touchscreen offers only as taps. */
  async function touch(page: Page) {
    const cdp = await page.context().newCDPSession(page);
    const send = (
      type: "touchStart" | "touchMove" | "touchEnd",
      x = 0,
      y = 0,
    ) =>
      cdp.send("Input.dispatchTouchEvent", {
        type,
        touchPoints: type === "touchEnd" ? [] : [{ x, y }],
      });
    return {
      /** Puts a finger down on an element, optionally rests it, and slides it onto a spot of another. */
      async slide(
        from: Locator,
        to: Locator,
        spot: "before" | "after",
        restMs: number,
      ): Promise<void> {
        const start = await pointAt(from);
        const end = await pointAt(to, spot);
        await send("touchStart", start.x, start.y);
        if (restMs > 0) await page.waitForTimeout(restMs);
        const steps = 12;
        for (let i = 1; i <= steps; i += 1) {
          await send(
            "touchMove",
            start.x + ((end.x - start.x) * i) / steps,
            start.y + ((end.y - start.y) * i) / steps,
          );
        }
        await send("touchEnd");
      },
    };
  }

  test("a finger that rests on a Card drags it; a quick swipe doesn't", async ({
    page,
  }) => {
    const finger = await touch(page);
    // Vertical, since a quick sideways swipe is the browser's own "back" gesture.
    await finger.slide(card(page, "Alpha"), card(page, "Charlie"), "after", 0);
    await expect(ghost(page)).toHaveCount(0);
    await expect(titles(page, "One")).toHaveText(["Alpha", "Bravo", "Charlie"]);

    await finger.slide(card(page, "Alpha"), card(page, "Delta"), "after", 600);
    await expect(titles(page, "Two")).toHaveText(["Delta", "Alpha"]);
    await expect(titles(page, "One")).toHaveText(["Bravo", "Charlie"]);
  });
});
