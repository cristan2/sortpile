import { expect, test, type Page } from "@playwright/test";
import {
  SEED_CARD_COUNT,
  SEED_LIST_COUNT,
  SEED_QUERY,
} from "../src/dev/seed.ts";
import { BOARD_RENDERED_MARK, DATA_LOADED_MARK } from "../src/perfMarks.ts";
import { pointAt, startDrag } from "./pointer.ts";

/**
 * The performance budget of SPEC §14.1, on the seeded Board of 1,000 Cards in 10 Lists. It runs
 * against the dev server, whose Svelte build is slower than production's, so the budget has margin
 * where users are. Each test prints what it measured (recorded in `docs/measurements/B8.md`).
 */

/** From the data being loaded to the Board on screen (§14.1). */
const RENDER_BUDGET_MS = 200;
/** The median of this many loads is held to the budget, so one slow load doesn't fail it. */
const RENDER_RUNS = 3;
/** 60 fps is a frame every 16.7 ms; this share of a drag's frames must come within the budget. */
const FRAME_BUDGET_MS = 20;
const FRAME_PERCENTILE = 0.95;
/** Pointer moves, one per frame, for each leg of the drag. */
const MOVES_PER_LEG = 40;
/** Frames the pointer rests at an edge, while the Board or a List auto-scrolls under it. */
const FRAMES_AT_EDGE = 60;
/** Inside the drag module's auto-scroll zone (§8.6). */
const EDGE_INSET_PX = 10;

const board = (page: Page) => page.locator(".board");
const lists = (page: Page) => board(page).locator("section.list");

async function openSeededBoard(page: Page): Promise<void> {
  await page.goto(`/?${SEED_QUERY}`);
  await expect(lists(page)).toHaveCount(SEED_LIST_COUNT);
  await expect(board(page).locator(".cards > .card")).toHaveCount(
    SEED_CARD_COUNT,
  );
}

/** Waits for the "Board rendered" mark and returns the time since "data loaded". */
async function renderTime(page: Page): Promise<number> {
  await page.waitForFunction(
    (name) => performance.getEntriesByName(name).length > 0,
    BOARD_RENDERED_MARK,
  );
  return page.evaluate(
    ([from, to]) => performance.measure("render", from, to).duration,
    [DATA_LOADED_MARK, BOARD_RENDERED_MARK] as const,
  );
}

const nextFrame = (page: Page) =>
  page.evaluate(
    () => new Promise<void>((done) => requestAnimationFrame(() => done())),
  );

test(`renders ${SEED_CARD_COUNT} Cards within ${RENDER_BUDGET_MS} ms of loading them`, async ({
  page,
}) => {
  await openSeededBoard(page);
  const times: number[] = [];
  for (let run = 0; run < RENDER_RUNS; run++) {
    await page.reload();
    times.push(await renderTime(page));
  }
  const median = [...times].sort((a, b) => a - b)[Math.floor(RENDER_RUNS / 2)]!;
  console.log(
    `render: median ${median.toFixed(1)} ms of ${times.map((t) => t.toFixed(1)).join(", ")} (budget ${RENDER_BUDGET_MS} ms)`,
  );
  expect(median).toBeLessThan(RENDER_BUDGET_MS);
});

test(`drags a Card across the Board with its ${FRAME_PERCENTILE * 100}th-percentile frame under ${FRAME_BUDGET_MS} ms`, async ({
  page,
}) => {
  await openSeededBoard(page);
  const view = page.viewportSize()!;
  await startDrag(page, lists(page).first().locator(".card").first());
  await expect(page.locator(".drag-ghost")).toBeVisible();

  // Record every frame from here until the drop.
  await page.evaluate(() => {
    const times: number[] = [];
    const record = (time: number) => {
      times.push(time);
      requestAnimationFrame(record);
    };
    requestAnimationFrame(record);
    Object.assign(window, { __frameTimes: times });
  });

  let from = await pointAt(lists(page).first().locator(".card").nth(2));
  const moveTo = async (x: number, y: number) => {
    for (let move = 1; move <= MOVES_PER_LEG; move++) {
      const share = move / MOVES_PER_LEG;
      await page.mouse.move(
        from.x + (x - from.x) * share,
        from.y + (y - from.y) * share,
      );
      await nextFrame(page);
    }
    from = { x, y };
  };
  const rest = async () => {
    for (let frame = 0; frame < FRAMES_AT_EDGE; frame++) await nextFrame(page);
  };

  // Across the Lists in view, to the right edge, where the Board scrolls sideways.
  await moveTo(view.width - EDGE_INSET_PX, view.height / 2);
  await rest();
  // Down to the bottom edge of the cards of a List, which scrolls too.
  const list = lists(page).nth(SEED_LIST_COUNT / 2);
  const cards = (await list.locator(".cards").boundingBox())!;
  const listBox = (await list.boundingBox())!;
  await moveTo(
    listBox.x + listBox.width / 2,
    cards.y + cards.height - EDGE_INSET_PX,
  );
  await rest();
  // And back across.
  await moveTo(view.width / 3, view.height / 3);

  const frames = await page.evaluate(() => {
    const times = (window as unknown as { __frameTimes: number[] })
      .__frameTimes;
    return times.slice(1).map((time, i) => time - times[i]!);
  });

  // The drag did what was meant to be measured.
  await expect(page.locator(".drag-ghost")).toBeVisible();
  expect(await board(page).evaluate((node) => node.scrollLeft)).toBeGreaterThan(
    0,
  );
  expect(
    await board(page)
      .locator(".cards")
      .evaluateAll((all) => all.some((node) => node.scrollTop > 0)),
  ).toBe(true);
  await page.mouse.up();

  const sorted = [...frames].sort((a, b) => a - b);
  const at = (share: number) => sorted[Math.ceil(sorted.length * share) - 1]!;
  const percentile = at(FRAME_PERCENTILE);
  console.log(
    `drag: ${frames.length} frames, median ${at(0.5).toFixed(1)} ms, p${FRAME_PERCENTILE * 100} ${percentile.toFixed(1)} ms, worst ${at(1).toFixed(1)} ms (budget ${FRAME_BUDGET_MS} ms)`,
  );
  expect(percentile).toBeLessThan(FRAME_BUDGET_MS);
});
