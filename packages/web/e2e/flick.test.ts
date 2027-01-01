import {
  apply,
  emptyState,
  sequentialIds,
  toBackup,
  type Context,
  type Id,
  type Operation,
} from "@sortpile/core";
import { expect, test, type Locator, type Page } from "@playwright/test";
import { AUTO_SCROLL_EDGE_PX, TOUCH_HOLD_MS } from "../src/drag/constants.ts";
import { pointAt, touch } from "./pointer.ts";
import { toggleLock } from "./start.ts";

/**
 * User flows of U34: a finger flicks a picked-up Card or Pile Item to the next Column (SPEC §8.11). Each
 * test restores a Backup, on a phone, of a Board of four Columns: "Next" (Ape, Bee and a link, Cat), "Soon"
 * (Dog) over "Later" (Elk), "Done" (Fox) and "Last". My pile also holds Yak and Zebu, which aren't Placed.
 */

const LINK = "https://cat.example/";
/** Long enough to pick up, short of the browser's own long press. */
const REST_MS = TOUCH_HOLD_MS + 100;

test.use({ viewport: { width: 390, height: 780 }, hasTouch: true });

function backup(): string {
  let time = Date.UTC(2026, 0, 1);
  const ctx: Context = { newId: sequentialIds("u34"), now: () => time++ };
  let state = emptyState();
  const step = (op: Operation): readonly Id[] => {
    const result = apply(state, op, ctx);
    state = result.state;
    return result.createdIds;
  };
  const boardId = step({ kind: "createBoard", name: "Animals" })[0]!;
  const add = (title: string, text: string) => {
    const listId = step({ kind: "addList", boardId, title })[0]!;
    if (text !== "") step({ kind: "addItemsFromLines", text, listId });
    return listId;
  };
  const next = add("Next", `Ape\nBee\n${LINK}`);
  const cat = state.lists[next]!.cardIds[2]!;
  step({ kind: "editCard", cardId: cat, titleOverride: "Cat" });
  add("Soon", "Dog");
  const later = add("Later", "Elk");
  add("Done", "Fox");
  add("Last", "");
  const toColumnId = state.boards[boardId]!.columns[1]!.id;
  step({ kind: "moveList", listId: later, toColumnId, toIndex: 1 });
  step({ kind: "addItemsFromLines", text: "Yak\nZebu" });
  return toBackup(state);
}

const card = (page: Page, title: string) =>
  page.locator(".board .cards > .card", { hasText: title });
const row = (page: Page, title: string) =>
  page.locator("li.item", { hasText: title });
const board = (page: Page) => page.locator(".board");
const popup = (page: Page) => page.getByRole("menu");
const ghost = (page: Page) => page.locator(".drag-ghost");
const undo = (page: Page) =>
  page.getByRole("button", { name: "Undo", exact: true });
const scrolled = (page: Page) => board(page).evaluate((n) => n.scrollLeft);
const scrollTo = (page: Page, left: number) =>
  board(page).evaluate((node, to) => (node.scrollLeft = to), left);

/** Each List's Cards, as "Next: Ape Bee". */
const layout = (page: Page) =>
  page
    .locator("section.list")
    .evaluateAll((lists) =>
      lists.map((list) =>
        [
          `${list.getAttribute("aria-label")}:`,
          ...[...list.querySelectorAll(".card .title")].map((title) =>
            title.textContent.trim(),
          ),
        ].join(" "),
      ),
    );
const START = [
  "Next: Ape Bee Cat",
  "Soon: Dog",
  "Later: Elk",
  "Done: Fox",
  "Last:",
];

async function hidePiles(page: Page): Promise<void> {
  await page.getByTitle("Hide piles").tap();
}

/** Scrolls the Board so that an element is in its middle. */
const centre = (locator: Locator) =>
  locator.evaluate((node) =>
    node.scrollIntoView({ inline: "center", block: "nearest" }),
  );

test.beforeEach(async ({ page }) => {
  await page.route(
    (url) => url.pathname.startsWith("/api/"),
    (route) => route.abort(),
  );
  await page.goto("/");
  await page.getByRole("button", { name: "Menu", exact: true }).click();
  const chooser = page.waitForEvent("filechooser");
  await page.getByRole("button", { name: "Restore backup…" }).click();
  await (
    await chooser
  ).setFiles({
    name: "animals.json",
    mimeType: "application/json",
    buffer: Buffer.from(backup()),
  });
  await page.getByRole("button", { name: "Replace all data" }).click();
  await expect.poll(() => layout(page)).toEqual(START);
});

test("a flick sends a Card to the end of the List on that side, and leaves the Board and the focus alone", async ({
  page,
}) => {
  await hidePiles(page);
  const finger = await touch(page);
  await centre(card(page, "Fox"));
  const before = await scrolled(page);

  await finger.flick(card(page, "Fox"), "right", REST_MS);
  await expect
    .poll(() => layout(page))
    .toEqual([...START.slice(0, 3), "Done:", "Last: Fox"]);
  await expect(ghost(page)).toHaveCount(0);
  expect(await scrolled(page)).toBe(before);
  await expect(page.locator("body")).toBeFocused();
  await undo(page).tap();
  await expect.poll(() => layout(page)).toEqual(START);

  await undo(page).blur();
  await scrollTo(page, 0);
  // Nothing is left of the first Column, or under the finger there.
  await finger.flick(card(page, "Bee"), "left", REST_MS);
  await expect(ghost(page)).toHaveCount(0);
  await expect.poll(() => layout(page)).toEqual(START);
  expect(await scrolled(page)).toBe(0);
});

test("a flick to a Column of several Lists asks which, and a tap outside cancels", async ({
  page,
}) => {
  await hidePiles(page);
  const finger = await touch(page);
  await centre(card(page, "Fox"));
  const before = await scrolled(page);

  await finger.flick(card(page, "Fox"), "left", REST_MS);
  await expect(popup(page).getByRole("menuitem")).toHaveText([/Soon/, /Later/]);
  // It stands out from the Cards it covers, whose surface it has: the page behind it is dimmed.
  await expect(popup(page)).toContainText("Move to");
  expect(
    await popup(page).evaluate(
      (node) => getComputedStyle(node.parentElement!).backgroundColor,
    ),
  ).toBe("rgba(0, 0, 0, 0.4)");
  // On Fox's badge, which the tap doesn't check.
  const badge = card(page, "Fox").getByRole("checkbox");
  const at = (await badge.boundingBox())!;
  await page.touchscreen.tap(at.x + at.width / 2, at.y + at.height / 2);
  await expect(popup(page)).toHaveCount(0);
  await page.waitForTimeout(REST_MS);
  await expect(badge).not.toBeChecked();
  await expect.poll(() => layout(page)).toEqual(START);
  expect(await scrolled(page)).toBe(before);

  await finger.flick(card(page, "Fox"), "left", REST_MS);
  await popup(page).getByRole("menuitem", { name: "Later" }).tap();
  await expect(popup(page)).toHaveCount(0);
  await expect
    .poll(() => layout(page))
    .toEqual([...START.slice(0, 2), "Later: Elk Fox", "Done:", "Last:"]);
  expect(await scrolled(page)).toBe(before);
  await undo(page).tap();
  await expect.poll(() => layout(page)).toEqual(START);
});

test("a Pile Item flicked right goes to the first Column in view", async ({
  page,
}) => {
  const finger = await touch(page);
  // To the left there is nothing.
  await finger.flick(row(page, "Yak"), "left", REST_MS);
  await expect(ghost(page)).toHaveCount(0);
  await expect.poll(() => layout(page)).toEqual(START);

  await finger.flick(row(page, "Yak"), "right", REST_MS);
  await expect
    .poll(() => layout(page))
    .toEqual(["Next: Ape Bee Cat Yak", ...START.slice(1)]);
  expect(await scrolled(page)).toBe(0);
  await undo(page).tap();
  await expect.poll(() => layout(page)).toEqual(START);

  await centre(page.getByRole("region", { name: "Done", exact: true }));
  const before = await scrolled(page);
  expect(before).toBeGreaterThan(0);
  await finger.flick(row(page, "Zebu"), "right", REST_MS);
  await expect
    .poll(() => layout(page))
    .toEqual([...START.slice(0, 3), "Done: Fox Zebu", "Last:"]);
  expect(await scrolled(page)).toBe(before);
});

test("a swipe with no rest scrolls the Board and moves nothing", async ({
  page,
}) => {
  await hidePiles(page);
  const finger = await touch(page);
  await finger.flick(card(page, "Bee"), "left", 0);
  await expect.poll(() => scrolled(page)).toBeGreaterThan(0);
  await expect(ghost(page)).toHaveCount(0);
  expect(await layout(page)).toEqual(START);
});

test("a drag that stops before the release drops where it is", async ({
  page,
}) => {
  await hidePiles(page);
  // The middle of both Cards is then on the screen.
  await scrollTo(page, 50);
  const finger = await touch(page);
  await finger.slide(card(page, "Ape"), card(page, "Dog"), "before", REST_MS);
  await expect
    .poll(() => layout(page))
    .toEqual(["Next: Bee Cat", "Soon: Ape Dog", ...START.slice(2)]);
});

test("a slow tap on a Card's title opens its link", async ({
  page,
  context,
}) => {
  await context.route(`${LINK}**`, (route) =>
    route.fulfill({ contentType: "text/html", body: "<title>Cat</title>" }),
  );
  await hidePiles(page);
  const finger = await touch(page);
  const opened = context.waitForEvent("page");
  await finger.tap(card(page, "Cat").getByRole("link"), REST_MS);
  expect((await opened).url()).toBe(LINK);
  expect(await layout(page)).toEqual(START);
  await expect(ghost(page)).toHaveCount(0);
});

test("a finger that rests near the Board's edge scrolls it only once it has moved there", async ({
  page,
}) => {
  await hidePiles(page);
  const finger = await touch(page);
  const bee = card(page, "Bee");
  // Puts its middle near the Board's left edge, where a drag auto-scrolls.
  await scrollTo(page, 100);
  const before = await scrolled(page);
  const { x } = (await board(page).boundingBox())!;
  const at = (await pointAt(bee)).x - x;
  expect(at).toBeGreaterThan(0);
  expect(at).toBeLessThan(AUTO_SCROLL_EDGE_PX);

  await finger.tap(bee, REST_MS);
  expect(await scrolled(page)).toBe(before);
  await finger.slide(card(page, "Dog"), bee, "middle", REST_MS, 500);
  expect(await scrolled(page)).toBeLessThan(before);
});

test("the Board doesn't auto-scroll while a finger goes sideways to its edge, only once it rests there", async ({
  page,
}) => {
  await hidePiles(page);
  // Made in the page, one move per frame: real touch events are too slow for a flick on a busy machine.
  const { before, moving, resting } = await card(page, "Bee").evaluate(
    async (node, { holdMs, edgePx }) => {
      const board = node.closest(".board")!;
      const { right } = board.getBoundingClientRect();
      const box = node.getBoundingClientRect();
      const clientY = (box.top + box.bottom) / 2;
      const send = (type: string, clientX: number) =>
        node.dispatchEvent(
          new PointerEvent(type, {
            pointerType: "touch",
            pointerId: 99,
            isPrimary: true,
            bubbles: true,
            clientX,
            clientY,
          }),
        );
      const wait = (ms: number) => new Promise((done) => setTimeout(done, ms));
      const start = (box.left + box.right) / 2;
      const before = board.scrollLeft;
      send("pointerdown", start);
      await wait(holdMs);
      for (let x = start; x < right - edgePx / 4; x += 12) {
        send("pointermove", x);
        await new Promise(requestAnimationFrame);
      }
      const moving = board.scrollLeft;
      await wait(500);
      const resting = board.scrollLeft;
      send("pointercancel", start);
      return { before, moving, resting };
    },
    { holdMs: REST_MS, edgePx: AUTO_SCROLL_EDGE_PX },
  );
  expect(moving).toBe(before);
  expect(resting).toBeGreaterThan(before);
});

test("a flick that starts slowly by the Board's edge doesn't scroll it", async ({
  page,
}) => {
  await hidePiles(page);
  await scrollTo(page, 100);
  const { before, after } = await card(page, "Bee").evaluate(
    async (node, holdMs) => {
      const board = node.closest(".board")!;
      const box = node.getBoundingClientRect();
      const start = {
        x: board.getBoundingClientRect().left + 30,
        y: (box.top + box.bottom) / 2,
      };
      const send = (type: string, dx = 0, dy = 0) =>
        node.dispatchEvent(
          new PointerEvent(type, {
            pointerType: "touch",
            pointerId: 99,
            isPrimary: true,
            bubbles: true,
            clientX: start.x + dx,
            clientY: start.y + dy,
          }),
        );
      const before = board.scrollLeft;
      send("pointerdown");
      await new Promise((done) => setTimeout(done, holdMs));
      // Past the tolerance, but less than that sideways.
      send("pointermove", -9, 5);
      // The callback of the frame that the move asked for runs before this one.
      await new Promise(requestAnimationFrame);
      const after = board.scrollLeft;
      send("pointercancel");
      return { before, after };
    },
    REST_MS,
  );
  expect(before).toBeGreaterThan(0);
  expect(after).toBe(before);
});

test("a flick changes nothing on a locked Board", async ({ page }) => {
  const finger = await touch(page);
  await toggleLock(page);
  await finger.flick(row(page, "Yak"), "right", REST_MS);
  await hidePiles(page);
  await centre(card(page, "Fox"));
  await finger.flick(card(page, "Fox"), "right", REST_MS);
  await finger.flick(card(page, "Fox"), "left", REST_MS);
  await expect(popup(page)).toHaveCount(0);
  await expect(ghost(page)).toHaveCount(0);
  expect(await layout(page)).toEqual(START);
});
