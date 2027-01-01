<script lang="ts">
  import {
    defaultPileId,
    isOwnPile,
    MAX_NAME_LENGTH,
    pileIdsInOrder,
    type Board,
    type CardColor,
  } from "@sortpile/core";
  import { untrack } from "svelte";
  import { countOf, displayName } from "../names.ts";
  import {
    changeBoard,
    defaultPileMove,
    settingsOf,
  } from "../state/boardSettings.ts";
  import { pileName } from "../state/piles.ts";
  import { getStore } from "../state/store.svelte.ts";
  import ColorPicker from "./ColorPicker.svelte";
  import PileChecklist from "./PileChecklist.svelte";

  /**
   * The Board settings of §7.1, from the Board picker: the Board's name, which a locked Board keeps (§3.6), its Board
   * colour (§7.7), which shows through `onpreview` before it is saved, its Default Pile (§4.9), with the offer to move
   * there the Items on the Board, and the Piles it shows (§7.2). Save applies what changed as one operation;
   * Esc and Cancel discard.
   */
  let {
    board,
    onpreview,
    onclose,
  }: {
    board: Board;
    onpreview: (color: CardColor | null) => void;
    onclose: () => void;
  } = $props();

  /** The select's value for following the main default. No Pile has it as its id. */
  const MAIN_DEFAULT = "";

  const store = getStore();
  const id = $props.id();
  const saved = untrack(() => settingsOf(board));
  let name = $state(saved.name);
  let color: CardColor | null = $state(saved.color);
  let pile = $state(saved.pileId ?? MAIN_DEFAULT);
  let hiddenPileIds = $state.raw(saved.hiddenPileIds);
  let moves = $state(false);
  /** Whether a colour was picked: the page is no longer dimmed then, so that the top bar shows it. */
  let previewing = $state(false);
  let problem = $state("");
  let dialog: HTMLDialogElement;

  const pileId = $derived(pile === MAIN_DEFAULT ? null : pile);
  const ownPiles = $derived(
    pileIdsInOrder(store.state).filter((id) => isOwnPile(store.state, id)),
  );
  const all = $derived(
    pileIdsInOrder(store.state).map((id) => ({
      id,
      name: pileName(store.state, id),
    })),
  );
  const move = $derived(defaultPileMove(store.state, board, pileId));
  const nameOf = (id: string) => displayName(pileName(store.state, id));

  function close(): void {
    dialog.close();
    onclose();
  }

  function save(event: SubmitEvent): void {
    event.preventDefault();
    const op = changeBoard(
      store.state,
      board,
      saved,
      { name, color, pileId, hiddenPileIds },
      moves ? move : undefined,
    );
    if (op !== null && store.do(op) === undefined) {
      // Shown here, because the app's error banner is out of reach behind the dialog.
      problem = store.error ?? "";
      store.dismissError();
      return;
    }
    close();
  }
</script>

<!-- Closing it, rather than removing it, hands the focus back to the Board picker. -->
<dialog
  class:previewing
  bind:this={dialog}
  {@attach (node) => node.showModal()}
  aria-labelledby="{id}-heading"
  {onclose}
>
  <form onsubmit={save}>
    <h2 id="{id}-heading">Board settings</h2>
    <label class="field">
      Name
      <input
        bind:value={name}
        required
        pattern=".*\S.*"
        maxlength={MAX_NAME_LENGTH}
        disabled={board.locked === true}
      />
    </label>
    {#if board.locked}
      <p class="muted">This board is locked. Unlock it to rename it.</p>
    {/if}
    <ColorPicker
      of="list"
      {color}
      onpick={(picked) => {
        color = picked;
        previewing = true;
        onpreview(picked);
      }}
    />
    <!-- With My pile alone there is nothing to choose. -->
    {#if ownPiles.length > 1}
      <label class="field">
        Default pile
        <select
          bind:value={
            () => pile,
            (picked) => {
              pile = picked;
              moves = false;
            }
          }
        >
          <option value={MAIN_DEFAULT}>
            The main default ({nameOf(defaultPileId(store.state))})
          </option>
          {#each ownPiles as own (own)}
            <option value={own}>{nameOf(own)}</option>
          {/each}
        </select>
      </label>
      <p class="muted">Takes what you add to the lists of this board.</p>
      {#if move !== undefined}
        <label class="check">
          <input type="checkbox" bind:checked={moves} />
          Also move the {countOf(move.itemIds.length, "Item")} on this board from
          {nameOf(move.from)} to {nameOf(move.to)}
        </label>
      {/if}
    {/if}
    <!-- As in the Piles panel, My pile alone is no choice, unless it is hidden. -->
    {#if all.length > 1 || all.some( ({ id }) => saved.hiddenPileIds.includes(id) )}
      <div class="field" role="group" aria-labelledby="{id}-piles">
        <span id="{id}-piles">Piles shown</span>
        <div class="piles">
          <PileChecklist
            {all}
            hiddenIds={hiddenPileIds}
            onchange={(ids) => (hiddenPileIds = ids)}
          />
        </div>
      </div>
    {/if}
    {#if problem !== ""}
      <p class="danger" role="alert">{problem}</p>
    {/if}
    <div class="buttons">
      <button type="submit">Save</button>
      <button type="button" onclick={close}>Cancel</button>
    </div>
  </form>
</dialog>

<style>
  form {
    display: flex;
    flex-direction: column;
    gap: var(--space-3);
  }

  p {
    margin: 0;
  }

  .muted {
    color: var(--color-text-muted);
  }

  .field {
    display: flex;
    flex-direction: column;
    gap: var(--space-1);
  }

  .check {
    display: flex;
    align-items: baseline;
    gap: var(--space-2);
  }

  .check input {
    flex: none;
  }

  /* Many Piles scroll here, rather than push the rest of the dialog off the screen. */
  .piles {
    max-height: var(--checklist-max-height);
    padding: var(--space-2);
    overflow-y: auto;
    overscroll-behavior: contain;
    border: 1px solid var(--color-border);
    border-radius: var(--radius);
  }

  /* Kept in sight where the whole dialog scrolls, as on a phone on its side. */
  .buttons {
    position: sticky;
    /* Over the dialog's padding, or what scrolls would show under the buttons. */
    bottom: calc(-1 * var(--space-4));
    display: flex;
    gap: var(--space-3);
    margin-bottom: calc(-1 * var(--space-4));
    padding-block: var(--space-2) var(--space-4);
    background: var(--color-surface);
  }
</style>
