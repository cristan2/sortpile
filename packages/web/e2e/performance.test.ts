import { expect, test, type Page } from "@playwright/test";
import {
  SEED_CARD_COUNT,
  SEED_FILTERED_QUERY,
  SEED_LIST_COUNT,
  SEED_QUERY,
  SEED_STACKED_QUERY,
} from "../src/dev/seed.ts";
import { AUTO_SCROLL_EDGE_PX } from "../src/drag/constants.ts";
import { BOARD_RENDERED_MARK, DATA_LOADED_MARK } from "../src/perfMarks.ts";
import { pointAt, startDrag } from "./pointer.ts";

/**
 * The performance budget of SPEC §14.1, on the seeded Board of 1,000 Cards in 10 Lists. It runs
 * against the dev server, whose Svelte build is slower than production's, so the budget has margin
 * where users are. Each test prints what it measured (recorded in `docs/measurements/B8.md`).
 */

/** From the data being loaded to the Board on screen (§14.1). */
const RENDER_BUDGET_MS = 200;
/**
 * Reloads before the ones that are measured. In traces, the second always held a major garbage
 * collection of the pages before it, and the third often an extra minor one, so neither shows what the
 * Board's own code costs (U40).
 */
const SETTLING_RELOADS = 3;
/** The median of this many loads is held to the budget, so one slow load doesn't fail it. */
const RENDER_RUNS = 3;
/** 60 fps is a frame every 16.7 ms; this share of a drag's frames must come within the budget. */
const FRAME_BUDGET_MS = 20;
const FRAME_PERCENTILE = 0.95;
/**
 * No frame, in a drag or on an idle Board, may take this long: a freeze the percentile would hide (T10
 * found one of about 400 ms, Edge laying out every skipped Card holding an `<img>`).
 */
const WORST_FRAME_MS = 100;
/** How long the idle Board is watched after loading: Edge's freeze came about 2.7 s after load. */
const IDLE_WATCH_MS = 5000;
/** Pointer moves, one per frame, for each leg of the drag. */
const MOVES_PER_LEG = 40;
/** Frames the pointer rests at an edge, while the Board or a List auto-scrolls under it. */
const FRAMES_AT_EDGE = 60;
/** How far from an edge the pointer rests: well inside the drag module's auto-scroll zone (§8.6). */
const EDGE_INSET_PX = AUTO_SCROLL_EDGE_PX / 4;

const board = (page: Page) => page.locator(".board");
const lists = (page: Page) => board(page).locator("section.list");

async function openSeededBoard(
  page: Page,
  query: string = SEED_QUERY,
): Promise<void> {
  await page.goto(`/?${query}`);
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

interface FrameRecorder {
  /** Stops recording and returns the time each active frame took. */
  stop(): number[];
}

/**
 * Times the active frames: those in which the pointer moved or something scrolled, as it does under an
 * auto-scroll. The idle frames of a drag, such as while the test is between two moves, would only
 * show the display's refresh rate, and enough of them would hide slow frames from the percentile.
 */
async function recordActiveFrames(page: Page): Promise<void> {
  await page.evaluate(() => {
    const durations: number[] = [];
    let active = false;
    let wasActive = false;
    let previous = 0;
    const mark = () => (active = true);
    const options = { capture: true, passive: true };
    window.addEventListener("pointermove", mark, options);
    document.addEventListener("scroll", mark, options);
    const record = (time: number) => {
      // A frame's cost shows in how late the next one comes.
      if (wasActive) durations.push(time - previous);
      wasActive = active;
      active = false;
      previous = time;
      frame = requestAnimationFrame(record);
    };
    let frame = requestAnimationFrame(record);
    const recorder: FrameRecorder = {
      stop: () => {
        cancelAnimationFrame(frame);
        window.removeEventListener("pointermove", mark, options);
        document.removeEventListener("scroll", mark, options);
        return durations;
      },
    };
    Object.assign(window, { __frameRecorder: recorder });
  });
}

const stopRecording = (page: Page) =>
  page.evaluate(() =>
    (
      window as unknown as { __frameRecorder: FrameRecorder }
    ).__frameRecorder.stop(),
  );

for (const [name, query] of [
  ["", SEED_QUERY],
  // The same Board with its Lists stacked in pairs, which share their Columns' height (§7.12).
  [" in stacked Lists", SEED_STACKED_QUERY],
  // The same Board with a filter that tests every Card (§10.3).
  [" of a filtered Board", SEED_FILTERED_QUERY],
] as const) {
  test(`renders ${SEED_CARD_COUNT} Cards${name} within ${RENDER_BUDGET_MS} ms of loading them`, async ({
    page,
  }) => {
    await openSeededBoard(page, query);
    const loads: number[] = [];
    for (let run = 0; run < SETTLING_RELOADS + RENDER_RUNS; run++) {
      await page.reload();
      loads.push(await renderTime(page));
    }
    const times = loads.slice(SETTLING_RELOADS);
    const median = [...times].sort((a, b) => a - b)[
      Math.floor(RENDER_RUNS / 2)
    ]!;
    console.log(
      `render${name}: median ${median.toFixed(1)} ms of ${times.map((t) => t.toFixed(1)).join(", ")} (budget ${RENDER_BUDGET_MS} ms)`,
    );
    expect(median).toBeLessThan(RENDER_BUDGET_MS);
  });
}

test(`drags a Card across the Board with its ${FRAME_PERCENTILE * 100}th-percentile frame under ${FRAME_BUDGET_MS} ms`, async ({
  page,
}) => {
  await openSeededBoard(page);
  const view = page.viewportSize()!;
  await startDrag(page, lists(page).first().locator(".card").first());
  await expect(page.locator(".drag-ghost")).toBeVisible();

  await recordActiveFrames(page);

  type Point = { x: number; y: number };
  /** Moves the pointer in a straight line, one step per frame, and returns where it ended. */
  const moveFrom = async (from: Point, to: Point): Promise<Point> => {
    for (let move = 1; move <= MOVES_PER_LEG; move++) {
      const share = move / MOVES_PER_LEG;
      await page.mouse.move(
        from.x + (to.x - from.x) * share,
        from.y + (to.y - from.y) * share,
      );
      await nextFrame(page);
    }
    return to;
  };
  const rest = async () => {
    for (let frame = 0; frame < FRAMES_AT_EDGE; frame++) await nextFrame(page);
  };

  // Across the Lists in view, to the right edge, where the Board scrolls sideways.
  let pointer = await pointAt(lists(page).first().locator(".card").nth(2));
  pointer = await moveFrom(pointer, {
    x: view.width - EDGE_INSET_PX,
    y: view.height / 2,
  });
  await rest();
  // Down to the bottom edge of the cards of a List, which scrolls too.
  const list = lists(page).nth(SEED_LIST_COUNT / 2);
  const cards = (await list.locator(".scroller").boundingBox())!;
  const listBox = (await list.boundingBox())!;
  pointer = await moveFrom(pointer, {
    x: listBox.x + listBox.width / 2,
    y: cards.y + cards.height - EDGE_INSET_PX,
  });
  await rest();
  // And back across.
  await moveFrom(pointer, { x: view.width / 3, y: view.height / 3 });

  const frames = await stopRecording(page);

  // The drag did what was meant to be measured.
  await expect(page.locator(".drag-ghost")).toBeVisible();
  expect(await board(page).evaluate((node) => node.scrollLeft)).toBeGreaterThan(
    0,
  );
  expect(
    await board(page)
      .locator(".scroller")
      .evaluateAll((all) => all.some((node) => node.scrollTop > 0)),
  ).toBe(true);
  await page.mouse.up();

  const sorted = [...frames].sort((a, b) => a - b);
  const durationAt = (share: number) =>
    sorted[Math.ceil(sorted.length * share) - 1]!;
  const percentile = durationAt(FRAME_PERCENTILE);
  const overBudget = sorted.filter((time) => time >= FRAME_BUDGET_MS).length;
  console.log(
    `drag: ${frames.length} active frames, median ${durationAt(0.5).toFixed(1)} ms, p${FRAME_PERCENTILE * 100} ${percentile.toFixed(1)} ms, worst ${durationAt(1).toFixed(1)} ms, ${overBudget} over budget (budget ${FRAME_BUDGET_MS} ms)`,
  );
  // Without this, a recorder that saw nothing would pass.
  expect(frames.length).toBeGreaterThan(MOVES_PER_LEG * 3);
  expect(percentile).toBeLessThan(FRAME_BUDGET_MS);
  expect(durationAt(1)).toBeLessThan(WORST_FRAME_MS);
});

test(`leaves an idle Board with no frame over ${WORST_FRAME_MS} ms`, async ({
  page,
}) => {
  await openSeededBoard(page);
  await renderTime(page);
  // Long Animation Frames from page load on (`buffered`), after the frame that rendered the Board,
  // whose cost the render budget holds.
  const [longest, rendered] = await page.evaluate(
    ([mark, watchMs]) =>
      new Promise<[number, number]>((done) => {
        const rendered = performance.getEntriesByName(mark)[0]!.startTime;
        let worst = 0;
        const take = (entries: PerformanceEntryList) => {
          for (const entry of entries)
            if (entry.startTime > rendered)
              worst = Math.max(worst, entry.duration);
        };
        const observer = new PerformanceObserver((list) =>
          take(list.getEntries()),
        );
        observer.observe({ type: "long-animation-frame", buffered: true });
        setTimeout(
          () => {
            take(observer.takeRecords());
            observer.disconnect();
            done([worst, rendered]);
          },
          rendered + watchMs - performance.now(),
        );
      }),
    [BOARD_RENDERED_MARK, IDLE_WATCH_MS] as const,
  );
  console.log(
    `idle: longest frame ${longest.toFixed(1)} ms in the ${IDLE_WATCH_MS} ms after the Board rendered at ${rendered.toFixed(0)} ms (limit ${WORST_FRAME_MS} ms)`,
  );
  expect(longest).toBeLessThan(WORST_FRAME_MS);
});

test(`adds a Pile of ${SEED_CARD_COUNT} Items to a List within ${RENDER_BUDGET_MS} ms`, async ({
  page,
}) => {
  await page.goto("/");
  const add = page.getByRole("textbox", { name: "Add to My pile" });
  await add.fill(
    Array.from(
      { length: SEED_CARD_COUNT },
      (_, index) => `Item ${index + 1}`,
    ).join("\n"),
  );
  await add.press("Enter");
  await page
    .getByRole("button", { name: `Add ${SEED_CARD_COUNT} to list…` })
    .click();

  // Timed in the page, from the choice to the frame that shows the Cards.
  const time = await page
    .getByRole("menu")
    .getByRole("menuitem")
    .first()
    .evaluate(async (choice: HTMLElement) => {
      const from = performance.now();
      choice.click();
      await new Promise<void>((done) =>
        requestAnimationFrame(() => setTimeout(done)),
      );
      return performance.now() - from;
    });

  await expect(board(page).locator(".cards > .card")).toHaveCount(
    SEED_CARD_COUNT,
  );
  console.log(
    `add from a Pile: ${time.toFixed(1)} ms (budget ${RENDER_BUDGET_MS} ms)`,
  );
  expect(time).toBeLessThan(RENDER_BUDGET_MS);
});
