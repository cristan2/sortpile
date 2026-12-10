<script lang="ts">
  import { itemsInOtherPiles, type Source } from "@sortpile/core";
  import { typeLabels } from "../names.ts";
  import { getStore } from "../state/store.svelte.ts";

  /**
   * Confirms "apply import options to all Items" (§5.5.3): every Item of a Source's Pile takes its Type
   * and metadata mode, as if it came in now, in one operation that undo takes back. An Item is shared,
   * so the dialog says that one also in another Pile changes there too.
   */
  const store = getStore();

  let dialog: HTMLDialogElement;
  let source: Source | null = $state.raw(null);
  let inOtherPiles = $state(0);

  export function show(target: Source): void {
    source = target;
    inOtherPiles = itemsInOtherPiles(store.state, target.id);
    dialog.showModal();
  }

  function applyToAll(): void {
    if (source !== null)
      store.do({ kind: "applyImportOptions", sourceId: source.id });
    dialog.close();
  }
</script>

<dialog bind:this={dialog} aria-labelledby="apply-options-title">
  <h2 id="apply-options-title">Apply import options to “{source?.name}”</h2>
  {#if source !== null}
    <p>
      Every Item of this Pile gets
      {source.type === "mixed"
        ? "the Type its URL implies"
        : `the Type “${typeLabels[source.type]}”`} and
      {source.useSharedMetadata
        ? "shared metadata where it has a catalog entry"
        : "the metadata of its own page"}, replacing its own choices.
    </p>
    <p>
      {#if inOtherPiles > 0}
        {inOtherPiles}
        {inOtherPiles === 1 ? "of its Items is" : "of its Items are"} also in another
        Pile, and change there too.
      {:else}
        An Item that is also in another Pile changes there too.
      {/if}
    </p>
  {/if}
  <div class="dialog-buttons">
    <!-- First, so that it has the focus when the dialog opens. -->
    <button onclick={() => dialog.close()}>Cancel</button>
    <button onclick={applyToAll}>Apply to all</button>
  </div>
</dialog>
