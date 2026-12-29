import { describe, expect, it } from "vitest";
import { helpGroups } from "./help.ts";

const keys = (platform: string) =>
  helpGroups(platform).flatMap((group) => group.rows.map((row) => row.keys));

describe("helpGroups", () => {
  it("lists every shortcut of §7.5 and gesture of §7.9", () => {
    expect(keys("Win32")).toEqual(
      expect.arrayContaining([
        "Ctrl+Z",
        "Ctrl+Y or Ctrl+Shift+Z",
        "/",
        "Enter",
        "Ctrl+Enter",
        "Space",
        "?",
        "Esc",
        "Delete",
        "Ctrl+Delete",
        "Alt+↑ / Alt+↓",
        "Alt+← / Alt+→",
        "Shift+Enter",
        "Paste several lines",
        "↓ / ↑",
        "↑ / ↓ or W / S",
        "← / → or A / D",
        "↑ / ↓ and Enter, or 1 to 9",
        "Shift+↑ / Shift+↓ or Shift+W / Shift+S",
        "Shift+← / Shift+→ or Shift+A / Shift+D",
        "Double-click",
        "Double-click a colour",
        "Click <",
        "Ctrl+click <",
        "Click the #N badge",
        "Point at a Pile mark",
        "Rest a finger, then drag",
        "Rest a finger, then flick left or right",
      ]),
    );
  });

  it("shows ⌘ for Ctrl, and fn for the Delete key, on a Mac", () => {
    const mac = keys("MacIntel");
    expect(mac).toEqual(
      expect.arrayContaining(["⌘+Enter", "⌘+click <", "⌘+fn+Delete"]),
    );
    expect(mac.filter((key) => key.includes("Ctrl"))).toEqual([]);
  });
});
