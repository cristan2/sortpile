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
        "Double-click",
        "Double-click a colour",
        "Click <",
        "Ctrl+click <",
        "Click the #N badge",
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
