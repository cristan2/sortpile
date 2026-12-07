<script lang="ts">
  import { MAX_NAME_LENGTH } from "@sortpile/core";
  import { untrack } from "svelte";

  /**
   * A focused one-line input for a name: Enter submits the trimmed text, Esc cancels (§7.5). Blank text
   * cancels too, so a Board or List never gets an empty name by accident.
   */
  let {
    value = "",
    label,
    placeholder = "",
    submitOnBlur = false,
    stayOpen = false,
    onsubmit,
    oncancel,
  }: {
    value?: string;
    /** The accessible name. */
    label: string;
    placeholder?: string;
    /** Leaving the field submits it, as an inline rename does; otherwise leaving cancels. */
    submitOnBlur?: boolean;
    /** The field stays after a submit, emptied, to add several in a row; and after a cancel. */
    stayOpen?: boolean;
    onsubmit: (text: string) => void;
    oncancel: () => void;
  } = $props();

  let text = $state(untrack(() => value));
  /**
   * Set once a one-time field has submitted or cancelled, so that the blur or key that follows (as its
   * parent removes it) can't submit or cancel it a second time. A `stayOpen` field never finishes.
   */
  let finished = false;

  function focus(input: HTMLInputElement): void {
    input.focus();
    input.select();
  }

  function submit(): void {
    if (finished) return;
    const trimmed = text.trim();
    if (trimmed === "") return cancel();
    if (stayOpen) text = "";
    else finished = true;
    onsubmit(trimmed);
  }

  function cancel(): void {
    if (finished) return;
    if (!stayOpen) finished = true;
    oncancel();
  }

  function onkeydown(event: KeyboardEvent): void {
    if (event.key === "Enter") {
      event.preventDefault();
      submit();
    } else if (event.key === "Escape") {
      // Kept from the menu or dialog around the field, which would close too.
      event.preventDefault();
      event.stopPropagation();
      cancel();
    }
  }
</script>

<input
  {@attach focus}
  bind:value={text}
  aria-label={label}
  {placeholder}
  maxlength={MAX_NAME_LENGTH}
  {onkeydown}
  onblur={() => (submitOnBlur ? submit() : cancel())}
/>

<style>
  input {
    box-sizing: border-box;
    width: 100%;
    min-width: 0;
  }
</style>
