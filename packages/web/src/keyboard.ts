/** The app-wide shortcuts of SPEC §7.5 that act on the history. */
export type HistoryShortcut = "undo" | "redo";

type KeyInfo = Pick<
  KeyboardEvent,
  "key" | "ctrlKey" | "metaKey" | "shiftKey" | "altKey" | "target"
>;

/**
 * Ctrl+Z undoes; Ctrl+Y and Ctrl+Shift+Z redo (Cmd on a Mac). None of them act while typing, where the
 * field's own undo applies.
 */
export function historyShortcut(event: KeyInfo): HistoryShortcut | null {
  if (!(event.ctrlKey || event.metaKey) || event.altKey) return null;
  if (isTyping(event.target)) return null;
  const key = event.key.toLowerCase();
  if (key === "z") return event.shiftKey ? "redo" : "undo";
  if (key === "y" && !event.shiftKey) return "redo";
  return null;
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
