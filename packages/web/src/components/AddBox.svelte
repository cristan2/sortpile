<script lang="ts">
  import { parseLines, type Board, type Id } from "@sortpile/core";
  import AddBoxSuggestions from "./AddBoxSuggestions.svelte";

  /**
   * The add box of §7.4, under a List and atop an Own pile, which overrides the placeholder. Enter adds
   * what is in it, one Item per line; Shift+Enter starts a new line; Esc empties it. Pasting several
   * lines adds them at once, and leaves what was typed. Ctrl+Enter (Cmd+Enter) adds as Enter does and
   * asks `onadd` to open the editor on the new Card, which a List's box does when the add made exactly one.
   *
   * With `onpick`, a List's box suggests the Items of every Pile that match a line of plain text. None is
   * selected until an arrow key does, so Enter still adds what was typed.
   */
  let {
    label,
    placeholder = "Paste a link or write something…",
    onadd,
    board,
    onpick,
  }: {
    /** The accessible name. */
    label: string;
    placeholder?: string;
    /** Resolves false when nothing could be added, and the text then stays. */
    onadd: (text: string, edit: boolean) => Promise<boolean>;
    /** The List's Board, which decides which suggestions are Placed. */
    board?: Board | undefined;
    /** Puts a suggested Item on the List; `edit` also opens its Card's editor. None: no suggestions. */
    onpick?: (itemId: Id, edit: boolean) => void;
  } = $props();

  let text = $state("");
  let box: HTMLTextAreaElement | undefined = $state();

  const listboxId = $props.id();
  let suggestions: AddBoxSuggestions | undefined = $state();
  let focused = $state(false);
  /** Esc closed the suggestions, until the text changes. */
  let dismissed = $state(false);
  /** The selected suggestion's element id. */
  let active: string | undefined = $state();
  /** A link, or several lines, is only ever added (§7.4). */
  const suggesting = $derived.by(() => {
    if (onpick === undefined || !focused || dismissed || text.includes("\n"))
      return false;
    return parseLines(text)[0]?.text !== undefined;
  });

  function oninput(): void {
    dismissed = false;
    active = undefined;
  }

  function pick(itemId: Id, edit: boolean): void {
    text = "";
    active = undefined;
    onpick?.(itemId, edit);
  }

  async function onpaste(event: ClipboardEvent): Promise<void> {
    const pasted = event.clipboardData?.getData("text/plain") ?? "";
    // One line is pasted as any typing is, to be finished and entered.
    if (parseLines(pasted).length < 2) return;
    event.preventDefault();
    if (!(await onadd(pasted, false))) text = pasted;
  }

  async function onkeydown(event: KeyboardEvent): Promise<void> {
    if (suggestions?.handleKey(event)) return;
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
    if (!(await onadd(entered, event.ctrlKey || event.metaKey))) text = entered;
  }
</script>

<textarea
  bind:this={box}
  bind:value={text}
  aria-label={label}
  {placeholder}
  rows="1"
  aria-autocomplete={onpick === undefined ? undefined : "list"}
  aria-controls={suggesting ? listboxId : undefined}
  aria-activedescendant={suggesting ? active : undefined}
  autocomplete="off"
  onfocus={() => (focused = true)}
  onblur={() => {
    focused = false;
    active = undefined;
  }}
  {oninput}
  {onkeydown}
  {onpaste}></textarea>
{#if suggesting && box !== undefined}
  <AddBoxSuggestions
    bind:this={suggestions}
    bind:active
    id={listboxId}
    query={text}
    {board}
    {box}
    onpick={pick}
    ondismiss={() => {
      dismissed = true;
      active = undefined;
    }}
  />
{/if}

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
