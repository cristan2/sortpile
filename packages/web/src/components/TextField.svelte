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
    clearOnSubmit = false,
    onsubmit,
    oncancel,
  }: {
    value?: string;
    /** The accessible name. */
    label: string;
    placeholder?: string;
    /** Leaving the field submits it, as an inline rename does; otherwise leaving cancels. */
    submitOnBlur?: boolean;
    /** Stay open and empty after a submit, to add several in a row. */
    clearOnSubmit?: boolean;
    onsubmit: (text: string) => void;
    oncancel: () => void;
  } = $props();

  let text = $state(untrack(() => value));
  /** Set once the field has submitted or cancelled for good, so a blur during removal does nothing. */
  let finished = false;

  function focus(input: HTMLInputElement): void {
    input.focus();
    input.select();
  }

  function submit(): void {
    if (finished) return;
    const trimmed = text.trim();
    if (trimmed === "") return cancel();
    if (clearOnSubmit) text = "";
    else finished = true;
    onsubmit(trimmed);
  }

  function cancel(): void {
    if (finished) return;
    finished = true;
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
