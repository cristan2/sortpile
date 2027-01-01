<script lang="ts">
  import type { Id } from "@sortpile/core";
  import { countOf } from "../names.ts";
  import { pileDeletion } from "../state/piles.ts";
  import { getStore } from "../state/store.svelte.ts";

  /**
   * Deleting an Own pile the user made (§4.9). One with Items asks what becomes of them: they move to My pile
   * with their Cards, or are deleted with them. An empty one goes at once, as undo brings it back.
   */
  let {
    ondeleted,
  }: {
    /** Called once the Pile is gone, to place the focus: what had it went with the Pile. */
    ondeleted: () => void;
  } = $props();

  const store = getStore();

  let dialog: HTMLDialogElement;
  let pileId: Id | null = $state.raw(null);
  const name = $derived(
    pileId === null ? "" : (store.state.piles[pileId]?.name ?? ""),
  );
  const deletion = $derived(pileDeletion(store.state, pileId ?? ""));

  export function show(id: Id): void {
    pileId = id;
    if (pileDeletion(store.state, id).items === 0) remove(true);
    else dialog.showModal();
  }

  function remove(keepItems: boolean): void {
    const done =
      pileId !== null && store.do({ kind: "deletePile", pileId, keepItems });
    dialog.close();
    // Refused, for a Card on a locked Board (§3.6): the Pile stays, and so does the focus.
    if (done) ondeleted();
  }
</script>

<dialog bind:this={dialog} aria-labelledby="delete-pile-title">
  <h2 id="delete-pile-title">Delete “{name}”</h2>
  <p>
    Move its {countOf(deletion.items, "Item")} to My pile, where their Cards stay,
    or delete them too?
    {#if deletion.deleted < deletion.items}
      Those a Source delivers too stay in its Pile either way.
    {/if}
  </p>
  {#if deletion.defaults !== undefined}
    {@const { main, boards, successor } = deletion.defaults}
    <p>
      {#if !main}
        It is the default of {countOf(boards, "Board")}.
      {:else if boards === 0}
        It is the default pile.
      {:else}
        It is the default pile, also chosen for {countOf(boards, "Board")}.
      {/if}
      {successor} takes its place.
    </p>
  {/if}
  <div class="dialog-buttons">
    <!-- First, so that it has the focus when the dialog opens. -->
    <button onclick={() => dialog.close()}>Cancel</button>
    <button onclick={() => remove(true)}>
      Move {countOf(deletion.items, "Item")} to My pile
    </button>
    {#if deletion.deleted > 0}
      <button class="danger" onclick={() => remove(false)}>
        Delete {countOf(
          deletion.deleted,
          "Item",
        )}{#if deletion.cards > 0}&nbsp;and {countOf(
            deletion.cards,
            "Card",
          )}{/if}
      </button>
    {/if}
  </div>
</dialog>
