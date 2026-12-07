<script lang="ts">
  import { getStore } from "../state/store.svelte.ts";
  import TextField from "./TextField.svelte";

  /** What shows when there are no Boards: the first run, or after the last one is deleted (§3.1). */
  const store = getStore();
</script>

<div class="no-boards">
  <h2>Create your first board</h2>
  <p>
    A board holds lists, and you sort cards across them. Type a name and press
    Enter.
  </p>
  <div class="field">
    <TextField
      label="Board name"
      placeholder="Board name"
      stayOpen
      onsubmit={(name) => store.createBoard(name)}
      oncancel={() => {}}
    />
  </div>
</div>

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

  .field {
    width: var(--menu-width);
  }
</style>
