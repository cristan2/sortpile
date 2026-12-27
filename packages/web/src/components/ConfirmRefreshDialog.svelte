<script lang="ts">
  import type { Id } from "@sortpile/core";
  import { flushSync } from "svelte";
  import { pileCount } from "../names.ts";
  import type { RefreshChoice } from "../sources/adapter.ts";
  import {
    emptiesPile,
    refreshChanges,
    type RefreshChange,
  } from "../state/sources.ts";
  import { getStore } from "../state/store.svelte.ts";

  /**
   * Asks which Piles an uploaded export that doesn't say whose it is (Goodreads', §4.8) refreshes, as another
   * person's would replace their Items. It lists each Pile with what would change in it. One the export has
   * nothing for starts unticked, and ticking it, which empties it, says so here and on the button: that button
   * is the only confirmation. One that may be another person's, as two Piles hold the same part, starts unticked too.
   */
  const store = getStore();

  let dialog: HTMLDialogElement;
  let choices: readonly RefreshChoice[] = $state.raw([]);
  /** The ids of the Sources ticked. Replaced whole, never changed in place. */
  let ticked: ReadonlySet<Id> = $state.raw(new Set());
  let answer: ((chosen: ReadonlySet<Id>) => void) | undefined;

  // As the data is now, which a synced copy may change meanwhile: a Source deleted since isn't listed.
  const piles = $derived.by(() => {
    const { state } = store;
    const together = refreshChanges(
      state,
      choices.filter(({ sourceId }) => ticked.has(sourceId)),
    );
    return choices.flatMap((choice) => {
      const source = state.sources[choice.sourceId];
      const change =
        together.get(choice.sourceId) ??
        refreshChanges(state, [choice]).get(choice.sourceId);
      return source === undefined || change === undefined
        ? []
        : [
            {
              id: source.id,
              name: source.name,
              missing: choice.missing,
              shared: choice.shared,
              ticked: ticked.has(source.id),
              empties: emptiesPile(state, choice),
              change,
            },
          ];
    });
  });
  const chosen = $derived(piles.filter((pile) => pile.ticked));

  /** Resolves with the ids of the Sources to refresh: none after Cancel or Esc. */
  export function ask(
    next: readonly RefreshChoice[],
  ): Promise<ReadonlySet<Id>> {
    // A file for another Pile, read meanwhile, takes the dialog over: the first one changes nothing.
    answer?.(new Set());
    choices = next;
    ticked = new Set(
      next
        .filter(
          ({ missing, shared }) =>
            missing === undefined && shared === undefined,
        )
        .map(({ sourceId }) => sourceId),
    );
    // The list is there when the dialog opens, so that its first checkbox has the focus.
    flushSync();
    dialog.showModal();
    return new Promise((resolve) => {
      answer = resolve;
    });
  }

  /** Answers at the click, not once the dialog has closed: the numbers shown are for the data as it is now. */
  function refresh(): void {
    answer?.(new Set(chosen.map((pile) => pile.id)));
    answer = undefined;
    dialog.close();
  }

  function closed(): void {
    answer?.(new Set());
    answer = undefined;
    choices = [];
  }

  function setTicked(id: Id, on: boolean): void {
    const others = [...ticked].filter((other) => other !== id);
    ticked = new Set(on ? [...others, id] : others);
  }

  function changeText({ added, removed }: RefreshChange): string {
    if (added === 0 && removed === 0) return "no Items added or removed";
    return [
      ...(added > 0 ? [`${added} added`] : []),
      ...(removed > 0 ? [`${removed} removed`] : []),
    ].join(", ");
  }

  /** What ticking a Pile the export has nothing for does. */
  function emptyText({ removed, orphaned }: RefreshChange): string {
    if (removed === 0) return "It has no Items to remove.";
    const items = removed === 1 ? "its only Item" : `all ${removed} Items`;
    if (orphaned === 0) return `Removes ${items}.`;
    if (removed === 1)
      return `Removes ${items}, which has a Card and moves to My pile.`;
    return `Removes ${items}; the ${orphaned} with ${orphaned === 1 ? "a Card moves" : "Cards move"} to My pile.`;
  }

  /** "Refresh 2 Piles, empty 1". */
  const buttonText = $derived.by(() => {
    const emptied = chosen.filter((pile) => pile.empties).length;
    const refreshed = chosen.length - emptied;
    if (chosen.length === 0) return "Refresh";
    if (refreshed === 0) return `Empty ${pileCount(emptied)}`;
    return `Refresh ${pileCount(refreshed)}${emptied === 0 ? "" : `, empty ${emptied}`}`;
  });
</script>

<dialog
  bind:this={dialog}
  aria-labelledby="confirm-refresh-title"
  onclose={closed}
>
  <h2 id="confirm-refresh-title">Refresh from this export?</h2>
  <p>
    The file doesn't say whose it is, so tick only the Piles it is for. The
    others stay as they are.
  </p>
  <ul>
    {#each piles as pile (pile.id)}
      <li>
        <label>
          <input
            type="checkbox"
            checked={pile.ticked}
            aria-describedby="refresh-change-{pile.id}"
            onchange={(event) =>
              setTicked(pile.id, event.currentTarget.checked)}
          />
          <strong>{pile.name}</strong>
        </label>
        <div class="change" id="refresh-change-{pile.id}">
          {pile.missing ?? changeText(pile.change)}
          {#if pile.shared !== undefined}
            <div>{pile.shared}</div>
          {/if}
          {#if pile.missing !== undefined}
            <!-- There before it has words, so that a screen reader says them when they come. -->
            <div role="status">
              {pile.ticked ? emptyText(pile.change) : ""}
            </div>
          {/if}
        </div>
      </li>
    {/each}
  </ul>
  <p role="status">
    {#if chosen.some((pile) => pile.missing === undefined && pile.change.orphaned > 0)}
      Removed Items that have a Card move to My pile.
    {/if}
  </p>
  <div class="dialog-buttons">
    <button onclick={() => dialog.close()}>Cancel</button>
    <button
      class:danger={chosen.some((pile) => pile.empties)}
      disabled={chosen.length === 0}
      onclick={refresh}
    >
      {buttonText}
    </button>
  </div>
</dialog>

<style>
  ul {
    display: flex;
    flex-direction: column;
    gap: var(--space-2);
    margin: var(--space-3) 0;
    padding: 0;
    list-style: none;
  }

  label {
    display: flex;
    align-items: baseline;
    gap: var(--space-2);
  }

  input {
    flex: none;
    width: 1rem;
    margin: 0;
  }

  /* Under the name, past the checkbox. */
  .change {
    padding-inline-start: calc(1rem + var(--space-2));
    color: var(--color-text-muted);
  }

  .change [role="status"] {
    color: var(--color-text);
  }
</style>
