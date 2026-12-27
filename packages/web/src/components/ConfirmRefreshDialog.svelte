<script lang="ts">
  import type { UploadRefresh } from "../sources/adapter.ts";
  import { refreshChange, type RefreshChange } from "../state/sources.ts";
  import { getStore } from "../state/store.svelte.ts";

  /**
   * Asks before an uploaded export that doesn't say whose it is (Goodreads', §4.4) refreshes its Piles, as
   * another person's would replace the Items of them all. It lists each Pile with what would change in it, and
   * those the export can't refresh with why.
   */
  const store = getStore();

  let dialog: HTMLDialogElement;
  let plan = $state.raw<UploadRefresh | null>(null);
  let answer: ((agreed: boolean) => void) | undefined;

  // As the data is now: a Source deleted since, by a synced copy, is not refreshed, so it isn't listed.
  const piles = $derived(
    (plan?.refreshes ?? []).flatMap((refresh) => {
      const source = store.state.sources[refresh.sourceId];
      return source === undefined
        ? []
        : [
            {
              id: source.id,
              name: source.name,
              change: refreshChange(store.state, refresh),
            },
          ];
    }),
  );

  /** Resolves with whether the person agreed: Cancel and Esc don't. */
  export function ask(next: UploadRefresh): Promise<boolean> {
    plan = next;
    dialog.returnValue = "";
    dialog.showModal();
    return new Promise((resolve) => {
      answer = resolve;
    });
  }

  function closed(): void {
    answer?.(dialog.returnValue === "refresh");
    answer = undefined;
    plan = null;
  }

  function changeText({ added, removed }: RefreshChange): string {
    if (added === 0 && removed === 0) return "no Items added or removed";
    return [
      ...(added > 0 ? [`${added} added`] : []),
      ...(removed > 0 ? [`${removed} removed`] : []),
    ].join(", ");
  }
</script>

<dialog
  bind:this={dialog}
  aria-labelledby="confirm-refresh-title"
  onclose={closed}
>
  <h2 id="confirm-refresh-title">Refresh from this export?</h2>
  <p>
    The file doesn't say whose it is, so check that it's yours. It refreshes
    these Piles:
  </p>
  <ul>
    {#each piles as pile (pile.id)}
      <li><strong>{pile.name}</strong>: {changeText(pile.change)}</li>
    {/each}
  </ul>
  {#if plan !== null && plan.errors.length > 0}
    <p>These stay as they are:</p>
    <ul>
      {#each plan.errors as { sourceId, message } (sourceId)}
        <li>
          <strong>{store.state.sources[sourceId]?.name}</strong>: {message}
        </li>
      {/each}
    </ul>
  {/if}
  {#if piles.some((pile) => pile.change.removed > 0)}
    <p>Removed Items that have a Card move to My pile.</p>
  {/if}
  <div class="dialog-buttons">
    <!-- First, so that it has the focus when the dialog opens. -->
    <button onclick={() => dialog.close()}>Cancel</button>
    <button onclick={() => dialog.close("refresh")}>
      Refresh {piles.length}
      {piles.length === 1 ? "Pile" : "Piles"}
    </button>
  </div>
</dialog>
