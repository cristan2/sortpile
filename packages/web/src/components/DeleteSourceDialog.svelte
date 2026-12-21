<script lang="ts">
  import { cardsOnlyFromSource, type Source } from "@sortpile/core";
  import { getStore } from "../state/store.svelte.ts";

  /**
   * Deleting a Source (§4.5). When some of its Items have Cards that no other Pile holds, it asks
   * whether those Cards go too: Keep Cards makes their Items Orphans in Everything else. Either way, the
   * Source's other Items are deleted, and undo brings it all back (§9.3).
   */
  const store = getStore();

  let dialog: HTMLDialogElement;
  let source: Source | null = $state.raw(null);
  let cards = $state(0);

  export function show(target: Source): void {
    source = target;
    cards = cardsOnlyFromSource(store.state, target.id);
    dialog.showModal();
  }

  function remove(keepCards: boolean): void {
    if (source !== null)
      store.do({ kind: "deleteSource", sourceId: source.id, keepCards });
    dialog.close();
  }
</script>

<dialog bind:this={dialog} aria-labelledby="delete-source-title">
  <h2 id="delete-source-title">Delete “{source?.name}”</h2>
  {#if cards > 0}
    <p>
      Delete its {cards}
      {cards === 1 ? "Card" : "Cards"} from your Boards too?
    </p>
  {:else}
    <p>The Source and its Pile will be deleted.</p>
  {/if}
  <div class="dialog-buttons">
    <!-- First, so that it has the focus when the dialog opens. -->
    <button onclick={() => dialog.close()}>Cancel</button>
    {#if cards > 0}
      <button onclick={() => remove(true)}>Keep Cards</button>
      <button class="danger" onclick={() => remove(false)}>Delete Cards</button>
    {:else}
      <button class="danger" onclick={() => remove(false)}>
        Delete source
      </button>
    {/if}
  </div>
</dialog>
