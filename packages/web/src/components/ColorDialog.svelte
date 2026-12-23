<script lang="ts">
  import type { CardColor, Operation } from "@sortpile/core";
  import { untrack } from "svelte";
  import { showBeside } from "../dialogPlace.ts";
  import { getStore } from "../state/store.svelte.ts";
  import ColorPicker from "./ColorPicker.svelte";

  /**
   * The List colour or Pile colour dialog (§7.7), from the List or Pile menu. The picked colour shows on
   * the List or Pile through `onpreview` before it is saved, so the dialog opens beside it and doesn't
   * dim the page. Save applies `operation` of the colour; Esc and Cancel discard.
   */
  let {
    heading,
    saved,
    operation,
    onpreview,
    onclose,
  }: {
    heading: string;
    /** The colour it has now, `null` for none. */
    saved: CardColor | null;
    operation: (color: CardColor | null) => Operation;
    onpreview: (color: CardColor | null) => void;
    onclose: () => void;
  } = $props();

  const store = getStore();
  const id = $props.id();
  let color: CardColor | null = $state(untrack(() => saved));
  let problem = $state("");
  let dialog: HTMLDialogElement;

  function close(): void {
    dialog.close();
    onclose();
  }

  function save(event: SubmitEvent): void {
    event.preventDefault();
    if (color !== saved && store.do(operation(color)) === undefined) {
      // Shown here, because the app's error banner is out of reach behind the dialog.
      problem = store.error ?? "";
      store.dismissError();
      return;
    }
    close();
  }
</script>

<!-- Closing it, rather than removing it, hands the focus back to the menu. -->
<dialog
  class="previewing"
  bind:this={dialog}
  {@attach showBeside}
  aria-labelledby="{id}-heading"
  {onclose}
>
  <form onsubmit={save}>
    <h2 id="{id}-heading">{heading}</h2>
    <ColorPicker
      of="list"
      {color}
      onpick={(picked) => {
        color = picked;
        onpreview(picked);
      }}
    />
    {#if problem !== ""}
      <p class="danger" role="alert">{problem}</p>
    {/if}
    <div class="buttons">
      <button type="submit">Save</button>
      <button type="button" onclick={close}>Cancel</button>
    </div>
  </form>
</dialog>

<style>
  form {
    display: flex;
    flex-direction: column;
    gap: var(--space-3);
  }

  p {
    margin: 0;
  }

  .buttons {
    display: flex;
    gap: var(--space-3);
  }
</style>
