<script lang="ts">
  import type { CardColor, List } from "@sortpile/core";
  import { untrack } from "svelte";
  import { showBeside } from "../dialogPlace.ts";
  import { getStore } from "../state/store.svelte.ts";
  import ColorPicker from "./ColorPicker.svelte";

  /**
   * The List colour dialog (§7.7), from the List menu. The picked colour shows on the List through
   * `onpreview` before it is saved, so the dialog opens beside the List and doesn't dim the page. Save
   * applies it as one operation; Esc and Cancel discard.
   */
  let {
    list,
    onpreview,
    onclose,
  }: {
    list: List;
    onpreview: (color: CardColor | null) => void;
    onclose: () => void;
  } = $props();

  const store = getStore();
  const id = $props.id();
  let color: CardColor | null = $state(untrack(() => list.color ?? null));
  let problem = $state("");
  let dialog: HTMLDialogElement;

  function close(): void {
    dialog.close();
    onclose();
  }

  function save(event: SubmitEvent): void {
    event.preventDefault();
    if (
      color !== (list.color ?? null) &&
      store.do({ kind: "setListColor", listId: list.id, color }) === undefined
    ) {
      // Shown here, because the app's error banner is out of reach behind the dialog.
      problem = store.error ?? "";
      store.dismissError();
      return;
    }
    close();
  }
</script>

<!-- Closing it, rather than removing it, hands the focus back to the List menu. -->
<dialog
  class="previewing"
  bind:this={dialog}
  {@attach showBeside}
  aria-labelledby="{id}-heading"
  {onclose}
>
  <form onsubmit={save}>
    <h2 id="{id}-heading">List colour</h2>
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
