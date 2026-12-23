/** The app-wide shortcuts of SPEC §7.5 that act on the history. */
// The other app-wide shortcuts, `/` and `?`, are `isSearchShortcut` and `isHelpShortcut`.
export type HistoryShortcut = "undo" | "redo";

type KeyInfo = Pick<
  KeyboardEvent,
  "key" | "ctrlKey" | "metaKey" | "shiftKey" | "altKey" | "target"
>;

/** A dialog edits a draft, so no shortcut may act on what is behind it while it has the focus. */
function inDialog(target: EventTarget | null): boolean {
  if (target === null || !("closest" in target)) return false;
  return (target as Element).closest("dialog") !== null;
}

/** `/` focuses the Board's text search, except while typing, where it is a character. */
export function isSearchShortcut(event: KeyInfo): boolean {
  return isCharacterShortcut(event, "/");
}

/** `?` opens Help (§7.9), except while typing. Shift, which most layouts need for it, is ignored. */
export function isHelpShortcut(event: KeyInfo): boolean {
  return isCharacterShortcut(event, "?");
}

function isCharacterShortcut(event: KeyInfo, character: string): boolean {
  if (event.key !== character) return false;
  if (event.ctrlKey || event.metaKey || event.altKey) return false;
  return !isTyping(event.target) && !inDialog(event.target);
}

/**
 * Ctrl+Z undoes; Ctrl+Y and Ctrl+Shift+Z redo (Cmd on a Mac). None of them act while typing, where the
 * field's own undo applies, nor in a dialog.
 */
export function historyShortcut(event: KeyInfo): HistoryShortcut | null {
  if (!(event.ctrlKey || event.metaKey) || event.altKey) return null;
  if (isTyping(event.target) || inDialog(event.target)) return null;
  const key = event.key.toLowerCase();
  if (key === "z") return event.shiftKey ? "redo" : "undo";
  if (key === "y" && !event.shiftKey) return "redo";
  return null;
}

/**
 * The keyboard's way to reorder what is otherwise dragged (§3.1, §3.2, §4.6): Alt+↑/↓ moves a Board in
 * the main menu or a Pile in its panel, Alt+←/→ a List by its header. Returns the step, or null for any
 * other key or while typing.
 */
export function reorderShortcut(
  event: KeyInfo,
  direction: "vertical" | "horizontal",
): -1 | 1 | null {
  if (!event.altKey || event.ctrlKey || event.metaKey || event.shiftKey)
    return null;
  if (isTyping(event.target)) return null;
  const [back, forward] =
    direction === "vertical"
      ? ["ArrowUp", "ArrowDown"]
      : ["ArrowLeft", "ArrowRight"];
  if (event.key === back) return -1;
  if (event.key === forward) return 1;
  return null;
}

/** What deleting from a Card deletes (§3.3): only the Card, or its Item everywhere. */
export type DeleteScope = "card" | "item";

/**
 * Ctrl (Cmd on a Mac) turns a Card's delete, by its control or by the Delete key, into its Item's.
 */
export function deleteScope(
  event: Pick<KeyboardEvent, "ctrlKey" | "metaKey">,
): DeleteScope {
  return event.ctrlKey || event.metaKey ? "item" : "card";
}

/** The tooltip of a Card's `<` control (§3.3), naming Cmd on a Mac (§7.5). `platform` is the browser's. */
export function moveToPileTooltip(platform: string): string {
  return `Move to Pile (${commandKeyName(platform)}+click: delete the Item from every Board and Pile)`;
}

export function isMac(platform: string): boolean {
  return platform.startsWith("Mac");
}

/** What the app calls Ctrl: ⌘ on a Mac (§7.5). `platform` is the browser's. */
export function commandKeyName(platform: string): string {
  return isMac(platform) ? "⌘" : "Ctrl";
}

/** The `type`s of an <input> that takes typed text, which has its own undo. */
const textInputTypes = new Set([
  "text",
  "search",
  "url",
  "tel",
  "email",
  "password",
  "number",
]);

/**
 * Whether keys sent to this element type text. A checkbox, radio, button or select doesn't, so Ctrl+Z
 * still undoes after one is clicked.
 */
export function isTyping(target: EventTarget | null): boolean {
  if (target === null || !("tagName" in target)) return false;
  const element = target as HTMLElement;
  if (element.tagName === "INPUT")
    return textInputTypes.has((element as HTMLInputElement).type);
  return element.tagName === "TEXTAREA" || element.isContentEditable;
}
