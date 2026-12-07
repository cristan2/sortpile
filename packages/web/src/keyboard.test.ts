import { describe, expect, it } from "vitest";
import { historyShortcut } from "./keyboard.ts";

const key = (
  key: string,
  modifiers: { ctrl?: boolean; meta?: boolean; shift?: boolean; alt?: boolean },
  target: EventTarget | null = null,
) =>
  historyShortcut({
    key,
    ctrlKey: modifiers.ctrl ?? false,
    metaKey: modifiers.meta ?? false,
    shiftKey: modifiers.shift ?? false,
    altKey: modifiers.alt ?? false,
    target,
  });

/** Stands in for a DOM element, which Node lacks. */
const element = (tagName: string, isContentEditable = false, type = "") =>
  ({ tagName, isContentEditable, type }) as unknown as EventTarget;
const input = (type: string) => element("INPUT", false, type);

describe("historyShortcut", () => {
  it("maps Ctrl+Z to undo, and Ctrl+Y and Ctrl+Shift+Z to redo", () => {
    expect(key("z", { ctrl: true })).toBe("undo");
    expect(key("y", { ctrl: true })).toBe("redo");
    expect(key("Z", { ctrl: true, shift: true })).toBe("redo");
    expect(key("z", { meta: true })).toBe("undo");
  });

  it("ignores other keys and plain letters", () => {
    expect(key("z", {})).toBeNull();
    expect(key("x", { ctrl: true })).toBeNull();
    expect(key("z", { ctrl: true, alt: true })).toBeNull();
    expect(key("y", { ctrl: true, shift: true })).toBeNull();
  });

  it("is ignored while typing", () => {
    expect(key("z", { ctrl: true }, input("text"))).toBeNull();
    expect(key("z", { ctrl: true }, input("search"))).toBeNull();
    expect(key("z", { ctrl: true }, element("TEXTAREA"))).toBeNull();
    expect(key("y", { ctrl: true }, element("DIV", true))).toBeNull();
  });

  it("still acts on controls that take no text", () => {
    expect(key("z", { ctrl: true }, element("BUTTON"))).toBe("undo");
    expect(key("z", { ctrl: true }, input("checkbox"))).toBe("undo");
    expect(key("z", { ctrl: true }, input("radio"))).toBe("undo");
    expect(key("y", { ctrl: true }, element("SELECT"))).toBe("redo");
  });
});
