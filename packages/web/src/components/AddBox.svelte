<script lang="ts">
  import { parseLines } from "@sortpile/core";

  /**
   * The add box of §7.4, under a List and atop My pile, which overrides the placeholder. Enter adds
   * what is in it, one Item per line; Shift+Enter starts a new line; Esc empties it. Pasting several
   * lines adds them at once, and leaves what was typed.
   */
  let {
    label,
    placeholder = "Add card…",
    onadd,
  }: {
    /** The accessible name. */
    label: string;
    placeholder?: string;
    /** Resolves false when nothing could be added, and the text then stays. */
    onadd: (text: string) => Promise<boolean>;
  } = $props();

  let text = $state("");

  async function onpaste(event: ClipboardEvent): Promise<void> {
    const pasted = event.clipboardData?.getData("text/plain") ?? "";
    // One line is pasted as any typing is, to be finished and entered.
    if (parseLines(pasted).length < 2) return;
    event.preventDefault();
    if (!(await onadd(pasted))) text = pasted;
  }

  async function onkeydown(event: KeyboardEvent): Promise<void> {
    if (event.key === "Escape") {
      event.preventDefault();
      text = "";
      (event.currentTarget as HTMLTextAreaElement).blur();
      return;
    }
    // While an input method composes a character, Enter belongs to it.
    if (event.key !== "Enter" || event.shiftKey || event.isComposing) return;
    event.preventDefault();
    const entered = text;
    if (entered.trim() === "") return;
    // Emptied at once, so that a repeated Enter can't add the same lines twice.
    text = "";
    if (!(await onadd(entered))) text = entered;
  }
</script>

<textarea
  bind:value={text}
  aria-label={label}
  {placeholder}
  rows="1"
  {onkeydown}
  {onpaste}></textarea>

<style>
  textarea {
    flex: none;
    box-sizing: border-box;
    width: 100%;
    max-height: var(--add-box-max-height);
    margin-top: var(--space-2);
    resize: none;
    field-sizing: content;
  }
</style>
