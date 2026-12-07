<script lang="ts">
  import { textMatcher, type Id, type List } from "@sortpile/core";
  import { tick } from "svelte";
  import { countRender } from "../devCounters.ts";
  import { getDrag } from "../drag/context.ts";
  import { displayName } from "../names.ts";
  import { getStore } from "../state/store.svelte.ts";
  import AddBox from "./AddBox.svelte";
  import CardEditor from "./CardEditor.svelte";
  import CardView from "./CardView.svelte";
  import InlineEdit from "./InlineEdit.svelte";
  import Menu from "./Menu.svelte";

  /**
   * One List of the Board: its header, its Cards that match the search, and its add box (§7.3, §7.4).
   * Its header drags it among the Board's Lists, and its Cards drop anywhere on it (§8.3, §8.5).
   */
  let { list }: { list: List } = $props();

  const store = getStore();
  const drag = getDrag();
  const title = $derived(displayName(list.title));

  const matches = $derived(textMatcher(store.search));

  /** The Cards to show, each with its Rank on list, which counts the ones the search hides. */
  const shown = $derived(
    list.cardIds.flatMap((id, index) => {
      const card = store.state.cards[id];
      const item = card && store.state.items[card.itemId];
      return card && item && matches(card, item)
        ? [{ card, item, rank: index + 1 }]
        : [];
    }),
  );

  // For the test that a drag re-renders no List (§8.8).
  $effect.pre(() => {
    void shown;
    countRender("list");
  });

  let cardList: HTMLUListElement | undefined = $state();
  let editingId: Id | null = $state(null);
  // Looked up in the State, not in `shown`: an edit can make the Card stop matching the search.
  const editing = $derived.by(() => {
    const card = editingId === null ? undefined : store.state.cards[editingId];
    const item = card && store.state.items[card.itemId];
    return card && item ? { card, item } : undefined;
  });

  async function add(text: string): Promise<boolean> {
    const added = store.do({
      kind: "addItemsFromLines",
      text,
      listId: list.id,
    });
    if (added === undefined) return false;
    await tick();
    cardList?.scrollTo({ top: cardList.scrollHeight });
    return true;
  }

  /** Deletes a Card. When it had the focus, the next one (or the previous) takes it. */
  async function remove(cardId: Id): Promise<void> {
    const index = shown.findIndex(({ card }) => card.id === cardId);
    const nextId = (shown[index + 1] ?? shown[index - 1])?.card.id;
    const focused = document.activeElement?.closest("[data-card-id]");
    const hadFocus = focused?.getAttribute("data-card-id") === cardId;
    store.do({ kind: "deleteCard", cardId });
    if (!hadFocus || nextId === undefined) return;
    await tick();
    cardList
      ?.querySelector<HTMLElement>(`[data-card-id="${CSS.escape(nextId)}"]`)
      ?.focus();
  }
</script>

<section
  class="list"
  aria-label={title}
  use:drag.draggable={{
    source: { kind: "list", listId: list.id },
    handle: "header",
    ghost: "header",
  }}
  use:drag.dropzone={{
    target: { kind: "list", listId: list.id },
    accepts: ["card", "item"],
    axis: "vertical",
    items: ".cards",
  }}
>
  <header>
    <h2>
      <InlineEdit
        value={list.title}
        label="List title"
        onsave={(title) =>
          store.do({ kind: "renameList", listId: list.id, title })}
      />
    </h2>
    <Menu label="List menu: {title}" align="end">
      {#snippet trigger()}⋯{/snippet}
      {#snippet children(close)}
        <button
          class="plain danger"
          onclick={() => {
            close();
            store.do({ kind: "deleteList", listId: list.id });
          }}
        >
          Delete list
        </button>
      {/snippet}
    </Menu>
  </header>
  <ul
    class="cards"
    bind:this={cardList}
    use:drag.autoscroll={{ axis: "vertical" }}
  >
    {#each shown as { card, item, rank } (card.id)}
      <CardView
        {card}
        {item}
        {rank}
        onedit={() => (editingId = card.id)}
        ondelete={() => remove(card.id)}
      />
    {/each}
  </ul>
  <AddBox label="Add card to {title}" onadd={add} />
  {#if editing !== undefined}
    <CardEditor
      card={editing.card}
      item={editing.item}
      onclose={() => (editingId = null)}
    />
  {/if}
</section>

<style>
  .list {
    display: flex;
    flex: none;
    flex-direction: column;
    box-sizing: border-box;
    width: var(--list-width);
    max-height: 100%;
    padding: var(--space-2);
    border: 1px solid var(--color-border);
    border-radius: var(--radius);
    background: var(--color-surface);
  }

  header {
    display: flex;
    cursor: grab;
    align-items: center;
    gap: var(--space-1);
  }

  h2 {
    flex: 1;
    min-width: 0;
  }

  .cards {
    min-height: 0;
    margin: 0;
    padding: var(--space-1);
    overflow-y: auto;
    list-style: none;
  }
</style>
