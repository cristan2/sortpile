// What the icon says of the last click (SPEC §19.4.4), by a shape as well as a colour.

/** How long a mark stays on the icon (default). */
export const MARK_TIME_MS = 1_500;

const MARKS = {
  /** The page is in sortpile. */
  saved: { text: "✓", color: "#1b6e2e" },
  /** sortpile had the page: no Card or Item was added, though the Item may have been updated. */
  "already-there": { text: "=", color: "#0b57d0" },
  /** The page couldn't be saved. */
  failed: { text: "✕", color: "#b3261e" },
} as const;
export type Mark = keyof typeof MARKS;

const MARK_TEXT_COLOR = "#ffffff";

let clearing: ReturnType<typeof setTimeout> | undefined;

export async function showMark(mark: Mark): Promise<void> {
  clearTimeout(clearing);
  clearing = setTimeout(
    () => void chrome.action.setBadgeText({ text: "" }),
    MARK_TIME_MS,
  );
  const { text, color } = MARKS[mark];
  await Promise.all([
    chrome.action.setBadgeBackgroundColor({ color }),
    chrome.action.setBadgeTextColor({ color: MARK_TEXT_COLOR }),
    chrome.action.setBadgeText({ text }),
  ]);
}
