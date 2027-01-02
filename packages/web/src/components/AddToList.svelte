<script lang="ts">
  import {
    boardListIds,
    itemsToPlace,
    type Board,
    type Id,
    type Item,
  } from "@sortpile/core";
  import { tick } from "svelte";
  import { getStore } from "../state/store.svelte.ts";
  import MoveChooser from "./MoveChooser.svelte";

  /**
   * "Add 5 to list…" (§7.2): adds the unplaced Items that a Pile shows, or that the search of all Piles
   * finds, to a List of the open Board or to a new one. Nothing shows with nothing to add, without a Board,
   * or on a locked one (§3.6).
   */
  let {
    board,
    items,
    placed,
    onadded,
  }: {
    board: Board | undefined;
    /** What shows, in the order it shows, rows not rendered included. */
    items: readonly Item[];
    /** The Items Placed on the Board, and their Duplicates. */
    placed: ReadonlySet<Id>;
    /** The button is gone by then, and the focus with it: the caller gives it a place. */
    onadded: () => void;
  } = $props();

  const store = getStore();
  const picked = $derived(
    board === undefined || board.locked
      ? undefined
      : itemsToPlace(
          store.state.items,
          placed,
          items.map((item) => item.id),
        ),
  );
  const count = $derived(picked?.itemIds.length ?? 0);
  let chooser: MoveChooser;
  /** While the popup is open, the button it is beside stays, even with nothing left to add. */
  let asking = $state(false);

  const lists = () =>
    (board === undefined ? [] : boardListIds(board)).map((id) => ({
      id,
      name: store.state.lists[id]?.title ?? "",
    }));

  async function ask(button: HTMLElement): Promise<void> {
    // What the button counts now is what is added, whatever changes while the popup is open.
    const adding = picked;
    if (adding === undefined) return;
    asking = true;
    const answer = await chooser.askOrName(button, {
      heading: `Add ${count} to`,
      label: `Add ${count} to which list?`,
      choices: lists(),
      // A refresh may change Items and Cards meanwhile, which the choices don't depend on.
      from: () => [
        store.state.settings.activeBoardId,
        store.state.boards,
        JSON.stringify(lists()),
      ],
    });
    asking = false;
    if (answer === undefined) return;
    store.addItems(
      adding,
      typeof answer === "string" ? { listId: answer } : answer,
    );
    await tick();
    onadded();
  }
</script>

{#if count > 0 || asking}
  <button onclick={(event) => ask(event.currentTarget)}>
    Add {count} to list…
  </button>
{/if}
<MoveChooser bind:this={chooser} />
