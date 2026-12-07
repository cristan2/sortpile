<script lang="ts">
  import { MY_PILE_ID, type Id } from "@sortpile/core";
  import { tick } from "svelte";
  import type { Pile } from "../state/piles.ts";
  import { getStore } from "../state/store.svelte.ts";
  import AddBox from "./AddBox.svelte";
  import PileItem from "./PileItem.svelte";

  /**
   * One Pile of the panel: its header row (name, Item count, unplaced count) and, when it is the open
   * one, its Items, without the placed ones unless `showPlaced`. My pile has an add box on top, and
   * its Items get no Card (§4.6, §7.4).
   */
  let {
    pile,
    placed,
    showPlaced,
    open,
    onopen,
  }: {
    pile: Pile;
    placed: ReadonlySet<Id>;
    showPlaced: boolean;
    open: boolean;
    onopen: () => void;
  } = $props();

  const store = getStore();
  const unplaced = $derived(
    pile.items.filter((item) => !placed.has(item.id)).length,
  );
  const shown = $derived(
    showPlaced ? pile.items : pile.items.filter((item) => !placed.has(item.id)),
  );

  let section: HTMLElement | undefined = $state();
  let itemList: HTMLUListElement | undefined = $state();

  async function add(text: string): Promise<boolean> {
    const added = store.do({ kind: "addItemsFromLines", text });
    if (added === undefined) return false;
    await tick();
    itemList?.scrollTo({ top: itemList.scrollHeight });
    return true;
  }

  /** Deletes an Item and its Cards. The next row (or the previous) takes the focus; with none, the Pile's header, not
   * the add box, where Ctrl+Z would be the field's own. */
  async function remove(itemId: Id): Promise<void> {
    const index = shown.findIndex((item) => item.id === itemId);
    const nextId = (shown[index + 1] ?? shown[index - 1])?.id;
    store.do({ kind: "deleteItem", itemId });
    await tick();
    const next =
      nextId === undefined
        ? section?.querySelector<HTMLElement>(".header")
        : itemList?.querySelector<HTMLElement>(
            `[data-drag-id="${CSS.escape(nextId)}"] button`,
          );
    next?.focus();
  }
</script>

<section bind:this={section} class="pile" class:open aria-label={pile.name}>
  <button class="plain header" aria-expanded={open} onclick={onopen}>
    <span class="name">{pile.name}</span>
    <span class="counts">
      {pile.items.length}
      {pile.items.length === 1 ? "item" : "items"} · {unplaced} unplaced
    </span>
  </button>
  {#if open}
    {#if pile.id === MY_PILE_ID}
      <AddBox label="Add to {pile.name}" placeholder="Add item…" onadd={add} />
    {/if}
    <ul class="items" bind:this={itemList}>
      {#each shown as item (item.id)}
        <PileItem
          {item}
          placed={placed.has(item.id)}
          ondelete={() => remove(item.id)}
        />
      {/each}
    </ul>
  {/if}
</section>

<style>
  .pile {
    display: flex;
    flex: none;
    flex-direction: column;
    min-height: 0;
  }

  .pile.open {
    flex: 0 1 auto;
  }

  .header {
    display: flex;
    flex-wrap: wrap;
    align-items: baseline;
    justify-content: space-between;
    gap: var(--space-2);
    width: 100%;
    text-align: start;
  }

  .name {
    font-weight: var(--font-weight-bold);
  }

  .counts {
    color: var(--color-text-muted);
    font-size: var(--font-size-small);
  }

  .items {
    min-height: 0;
    margin: 0;
    padding: var(--space-1);
    overflow-y: auto;
    list-style: none;
  }
</style>
