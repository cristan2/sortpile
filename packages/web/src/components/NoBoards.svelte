<script lang="ts">
  import { MAX_NAME_LENGTH } from "@sortpile/core";
  import { getStore } from "../state/store.svelte.ts";

  /** What shows when there are no Boards: the first run, or after the last one is deleted (§3.1). */
  const store = getStore();

  let name = $state("");

  function create(event: SubmitEvent): void {
    event.preventDefault();
    const trimmed = name.trim();
    if (trimmed === "") return;
    const id = store.do({ kind: "createBoard", name: trimmed })?.createdIds[0];
    if (id !== undefined) store.openBoard(id);
  }
</script>

<form class="no-boards" onsubmit={create}>
  <h2>Create your first board</h2>
  <p>A board holds lists, and you sort cards across them.</p>
  <div class="row">
    <input
      bind:value={name}
      aria-label="Board name"
      placeholder="Board name"
      maxlength={MAX_NAME_LENGTH}
    />
    <button type="submit">Create board</button>
  </div>
</form>

<style>
  .no-boards {
    padding: var(--space-4);
  }

  h2 {
    font-size: var(--font-size-title);
  }

  p {
    color: var(--color-text-muted);
  }

  .row {
    display: flex;
    gap: var(--space-2);
    width: var(--menu-width);
  }

  input {
    flex: 1;
    min-width: 0;
  }
</style>
