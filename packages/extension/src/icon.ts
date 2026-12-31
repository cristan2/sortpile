// What the icon says: for a moment what became of a click, and else how many pages wait (SPEC §19.4.4). Each has a
// shape of its own as well as a colour.
import { iconFiles, type IconForm } from "./iconFiles.ts";

/** How long a mark stays on the icon (default). */
export const MARK_TIME_MS = 1_500;

const LIGHT = "#ffffff";
const DARK = "#1a1a1a";

const MARKS = {
  /** The page is in sortpile. */
  saved: { text: "✓", color: LIGHT, background: "#1b6e2e" },
  /** sortpile had the page: no Card or Item was added, though the Item may have been updated. */
  "already-there": { text: "=", color: LIGHT, background: "#5c5c5c" },
  /** The page couldn't be saved. */
  failed: { text: "✕", color: LIGHT, background: "#b3261e" },
} as const;
export type Mark = keyof typeof MARKS;

interface Badge {
  readonly text: string;
  readonly color: string;
  readonly background: string;
}

/** The icon's form that the browser shows, so that it isn't set again. */
let form: IconForm | undefined;

const TITLE = "Save to sortpile";

let mark: Mark | undefined;
let clearing: ReturnType<typeof setTimeout> | undefined;
/** Pages that aren't in sortpile. */
let outsideCount = 0;

export function showMark(shown: Mark): Promise<void> {
  mark = shown;
  clearTimeout(clearing);
  clearing = setTimeout(() => {
    mark = undefined;
    void draw();
  }, MARK_TIME_MS);
  return draw();
}

/**
 * Shows the number of pages that aren't in sortpile for as long as there are any, under a mark that is there for the
 * moment: those that wait for it, and those it can't take.
 */
export async function showWaiting(
  waiting: number,
  refused: number,
): Promise<void> {
  outsideCount = waiting + refused;
  const lines = [
    TITLE,
    ...(waiting > 0 ? [waitingText(waiting)] : []),
    ...(refused > 0 ? [refusedText(refused)] : []),
  ];
  await Promise.all([
    draw(),
    chrome.action.setTitle({ title: lines.join("\n") }),
  ]);
}

export function waitingText(count: number): string {
  return count === 1
    ? "1 page is waiting. Open sortpile to save it."
    : `${count} pages are waiting. Open sortpile to save them.`;
}

export function refusedText(count: number): string {
  return count === 1
    ? "sortpile can't take 1 page. The settings show it."
    : `sortpile can't take ${count} pages. The settings show them.`;
}

let latestForm: Promise<unknown> = Promise.resolve();

/** Sets the icon itself, one change at a time. It never fails: the badge says the same by its shape. */
function drawForm(): Promise<unknown> {
  latestForm = latestForm.then(async () => {
    const next: IconForm = mark ?? (outsideCount > 0 ? "waiting" : "resting");
    if (next === form) return;
    try {
      await chrome.action.setIcon({ path: iconFiles(next) });
      form = next;
    } catch (error) {
      console.error("The icon could not be changed.", error);
    }
  });
  return latestForm;
}

async function draw(): Promise<void> {
  const badge: Badge =
    mark !== undefined
      ? MARKS[mark]
      : {
          text: outsideCount === 0 ? "" : String(outsideCount),
          color: DARK,
          background: "#f5b301",
        };
  await Promise.all([
    drawForm(),
    chrome.action.setBadgeBackgroundColor({ color: badge.background }),
    chrome.action.setBadgeTextColor({ color: badge.color }),
    chrome.action.setBadgeText({ text: badge.text }),
  ]);
}
