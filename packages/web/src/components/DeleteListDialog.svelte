<script lang="ts">
  import type { List } from "@sortpile/core";
  import { countOf, displayName } from "../names.ts";
  import { listDeletion } from "../state/listDeletion.ts";
  import { getStore } from "../state/store.svelte.ts";

  /**
   * "Delete list…" of the List menu, for a List with Cards (§3.2): whether they go back to their Piles, or
   * their Items are deleted too. An answer closes the dialog and goes to `onpick`; Cancel and Esc change nothing.
   */
  let {
    list,
    hidden,
    onpick,
    onclose,
  }: {
    list: List;
    /** How many of its Cards the search or the filter hides. */
    hidden: number;
    onpick: (keepItems: boolean) => void;
    onclose: () => void;
  } = $props();

  const store = getStore();
  const id = $props.id();
  const deletion = $derived(listDeletion(store.state, list));
  const one = $derived(deletion.cards === 1);
  /** Several Cards can share one Item (§3.4). */
  const items = $derived(deletion.items === 1 ? "Item" : "Items");
  let dialog: HTMLDialogElement;

  // Closing it, rather than removing it, hands the focus back to the menu.
  function close(): void {
    dialog.close();
    onclose();
  }

  function pick(keepItems: boolean): void {
    close();
    onpick(keepItems);
  }
</script>

<dialog
  bind:this={dialog}
  {@attach (node: HTMLDialogElement) => node.showModal()}
  aria-labelledby="{id}-heading"
  {onclose}
>
  <h2 id="{id}-heading">Delete “{displayName(list.title)}”</h2>
  <p>
    {#if one}
      Its Card can go back to its Pile, or its Item can be deleted, from every
      Board and Pile.
    {:else}
      Its {deletion.cards} Cards can go back to their Piles, or their {items} can
      be deleted, from every Board and Pile.
    {/if}
    {#if deletion.otherCards > 0}
      Deleting the {items} also deletes {countOf(deletion.otherCards, "Card")} in
      other Lists.
    {/if}
  </p>
  {#if hidden > 0}
    <p>
      This includes {countOf(hidden, "Card")} hidden by the search or the filters.
    </p>
  {/if}
  <div class="dialog-buttons">
    <!-- First, so that it has the focus when the dialog opens. -->
    <button onclick={close}>Cancel</button>
    <button onclick={() => pick(true)}>
      {one ? "Move to Pile" : "Move to Piles"}
    </button>
    <button class="danger" onclick={() => pick(false)}>
      Delete {items}
    </button>
  </div>
</dialog>

<style>
  h2 {
    overflow-wrap: anywhere;
  }
</style>
