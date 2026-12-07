<script lang="ts">
  import type { List } from "@sortpile/core";
  import { displayName } from "../names.ts";
  import { getStore } from "../state/store.svelte.ts";
  import InlineEdit from "./InlineEdit.svelte";
  import Menu from "./Menu.svelte";

  /** One List of the Board: its header, and the space its Cards fill in B4b. */
  let { list }: { list: List } = $props();

  const store = getStore();
  const title = $derived(displayName(list.title));
</script>

<section class="list" aria-label={title}>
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
    align-items: center;
    gap: var(--space-1);
  }

  h2 {
    flex: 1;
    min-width: 0;
  }
</style>
