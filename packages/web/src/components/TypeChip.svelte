<script lang="ts">
  import { itemTypes, type Item, type ItemType } from "@sortpile/core";
  import { typeLabels } from "../names.ts";
  import { getStore } from "../state/store.svelte.ts";

  /**
   * The small "Type?" chip of an Item whose page gave a JSON-LD type that is in neither core's table nor
   * the owner's mappings (§5.5.1). Clicking it offers the five Types; choosing one types the Item, and
   * every other Item of that page type with no Type, and remembers the pair. It shows nothing for any
   * other Item. A native list, because a Card clips whatever sticks out of it (§14.1).
   */
  let { item }: { item: Item } = $props();

  const store = getStore();
  const unknown = $derived(
    item.targetUrl !== undefined &&
      item.type === undefined &&
      item.pageType !== undefined,
  );

  function chosen(event: Event & { currentTarget: HTMLSelectElement }): void {
    const type = event.currentTarget.value as ItemType | "";
    // Back to the chip's own text, in case the Item keeps no Type.
    event.currentTarget.value = "";
    if (type !== "") store.assignPageType(item.id, type);
  }
</script>

{#if unknown}
  <!-- A double-click on the chip must not open the Card editor. -->
  <select
    class="type-chip"
    aria-label="Type? Choose a Type for {item.pageType}"
    title="This page says it is a {item.pageType}. Choose the Type it means."
    onchange={chosen}
    ondblclick={(event) => event.stopPropagation()}
  >
    <option value="">Type?</option>
    {#each itemTypes as type (type)}
      <option value={type}>{typeLabels[type]}</option>
    {/each}
  </select>
{/if}

<style>
  .type-chip {
    flex: none;
    width: auto;
    padding-block: 0;
    font-size: var(--font-size-small);
  }
</style>
