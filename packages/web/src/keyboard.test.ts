import { describe, expect, it } from "vitest";
import {
  deleteScope,
  moveToPileTooltip,
  historyShortcut,
  isHelpShortcut,
  isMoveToPileShortcut,
  isSearchShortcut,
  moveShortcut,
  reorderShortcut,
} from "./keyboard.ts";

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

describe("shortcuts in a dialog, and the search key", () => {
  const inDialog = {
    tagName: "BUTTON",
    closest: () => ({}),
  } as unknown as EventTarget;
  const slash = (target: EventTarget | null, ctrlKey = false) =>
    isSearchShortcut({
      key: "/",
      ctrlKey,
      metaKey: false,
      shiftKey: false,
      altKey: false,
      target,
    });

  it("leaves a dialog alone", () => {
    expect(key("z", { ctrl: true }, inDialog)).toBeNull();
    expect(slash(inDialog)).toBe(false);
  });

  it("takes / for search except while typing or with a modifier", () => {
    expect(slash(element("BUTTON"))).toBe(true);
    expect(slash(input("text"))).toBe(false);
    expect(slash(element("TEXTAREA"))).toBe(false);
    expect(slash(null, true)).toBe(false);
  });
});

describe("reorderShortcut", () => {
  const press = (
    key: string,
    direction: "vertical" | "horizontal",
    modifiers: { alt?: boolean; shift?: boolean } = { alt: true },
    target: EventTarget | null = null,
  ) =>
    reorderShortcut(
      {
        key,
        ctrlKey: false,
        metaKey: false,
        shiftKey: modifiers.shift ?? false,
        altKey: modifiers.alt ?? false,
        target,
      },
      direction,
    );

  it("maps Alt+arrows along the direction to a step", () => {
    expect(press("ArrowUp", "vertical")).toBe(-1);
    expect(press("ArrowDown", "vertical")).toBe(1);
    expect(press("ArrowLeft", "horizontal")).toBe(-1);
    expect(press("ArrowRight", "horizontal")).toBe(1);
  });

  it("ignores other arrows, a missing Alt, other modifiers, and typing", () => {
    expect(press("ArrowLeft", "vertical")).toBeNull();
    expect(press("ArrowUp", "vertical", {})).toBeNull();
    expect(press("ArrowUp", "vertical", { alt: true, shift: true })).toBeNull();
    expect(
      press("ArrowUp", "vertical", { alt: true }, input("text")),
    ).toBeNull();
  });
});

describe("deleteScope", () => {
  it("deletes the Item with Ctrl or Cmd, else only the Card", () => {
    expect(deleteScope({ ctrlKey: false, metaKey: false })).toBe("card");
    expect(deleteScope({ ctrlKey: true, metaKey: false })).toBe("item");
    expect(deleteScope({ ctrlKey: false, metaKey: true })).toBe("item");
  });
});

describe("moveToPileTooltip", () => {
  it("names Ctrl, and Cmd on a Mac", () => {
    expect(moveToPileTooltip("Win32")).toContain("(Ctrl+click:");
    expect(moveToPileTooltip("MacIntel")).toContain("(⌘+click:");
  });
});

describe("isHelpShortcut", () => {
  const press = (
    target: EventTarget | null,
    extra: Partial<Parameters<typeof isHelpShortcut>[0]> = {},
  ) =>
    isHelpShortcut({
      key: "?",
      ctrlKey: false,
      metaKey: false,
      shiftKey: true,
      altKey: false,
      target,
      ...extra,
    });

  it("takes ? outside a text field, with or without Shift", () => {
    expect(press(null)).toBe(true);
    expect(press(element("BUTTON"), { shiftKey: false })).toBe(true);
    expect(press(input("checkbox"))).toBe(true);
  });

  it("leaves ? to a text field and to a dialog", () => {
    expect(press(input("text"))).toBe(false);
    expect(press(input("search"))).toBe(false);
    expect(press(element("TEXTAREA"))).toBe(false);
    expect(press(element("DIV", true))).toBe(false);
    const inside = { closest: () => ({}) } as unknown as EventTarget;
    expect(press(inside)).toBe(false);
  });

  it("ignores other keys and ? with Ctrl, Cmd or Alt", () => {
    expect(press(null, { key: "/" })).toBe(false);
    expect(press(null, { ctrlKey: true })).toBe(false);
    expect(press(null, { metaKey: true })).toBe(false);
    expect(press(null, { altKey: true })).toBe(false);
  });
});

describe("isMoveToPileShortcut", () => {
  const none = {
    ctrlKey: false,
    metaKey: false,
    shiftKey: false,
    altKey: false,
    target: null,
  };

  it("is P, in either case, with no modifier and not while typing", () => {
    expect(isMoveToPileShortcut({ ...none, key: "p" })).toBe(true);
    // Caps Lock.
    expect(isMoveToPileShortcut({ ...none, key: "P" })).toBe(true);
    expect(isMoveToPileShortcut({ ...none, key: "o" })).toBe(false);
    for (const modifier of ["ctrlKey", "metaKey", "altKey", "shiftKey"])
      expect(
        isMoveToPileShortcut({ ...none, key: "p", [modifier]: true }),
      ).toBe(false);
    for (const target of [input("text"), element("TEXTAREA")])
      expect(isMoveToPileShortcut({ ...none, key: "p", target })).toBe(false);
  });
});

describe("moveShortcut", () => {
  const none = {
    ctrlKey: false,
    metaKey: false,
    shiftKey: false,
    altKey: false,
    target: null,
  };
  /** An element of which `closest` finds itself for the selectors that name `part`. */
  const within = (part: string, tagName = "DIV") =>
    ({
      tagName,
      isContentEditable: false,
      closest: (selector: string) => (selector.includes(part) ? {} : null),
    }) as unknown as EventTarget;

  it.each([
    ["ArrowUp", "w", "up"],
    ["ArrowDown", "s", "down"],
    ["ArrowLeft", "a", "left"],
    ["ArrowRight", "d", "right"],
  ])("reads %s and %s as %s", (arrow, letter, direction) => {
    const sideways = direction === "left" || direction === "right";
    // With Shift, a letter comes as a capital.
    for (const [plain, shifted] of [
      [arrow, arrow],
      [letter, letter.toUpperCase()],
    ] as const) {
      expect(moveShortcut({ ...none, key: plain })).toEqual({
        moves: sideways ? "card" : "focus",
        direction,
      });
      expect(moveShortcut({ ...none, key: shifted, shiftKey: true })).toEqual({
        moves: sideways ? "focus" : "card",
        direction,
      });
    }
  });

  it("ignores other keys and other modifiers", () => {
    expect(moveShortcut({ ...none, key: "e" })).toBeNull();
    expect(moveShortcut({ ...none, key: "Enter" })).toBeNull();
    for (const modifier of ["ctrlKey", "metaKey", "altKey"])
      expect(
        moveShortcut({ ...none, key: "ArrowLeft", [modifier]: true }),
      ).toBeNull();
  });

  it("is ignored while typing, in a dialog and on what uses the keys itself", () => {
    for (const target of [
      input("text"),
      element("TEXTAREA"),
      element("DIV", true),
      within("dialog"),
      within("select", "SELECT"),
      within("separator"),
      within("data-own-keys", "BUTTON"),
    ])
      expect(moveShortcut({ ...none, key: "d", target })).toBeNull();
    expect(
      moveShortcut({ ...none, key: "d", target: within("no such part", "LI") }),
    ).not.toBeNull();
  });
});
