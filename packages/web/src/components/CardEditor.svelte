<script lang="ts">
  import {
    itemTitle,
    type Card,
    type Item,
    type Operation,
  } from "@sortpile/core";
  import { untrack } from "svelte";
  import { getStore } from "../state/store.svelte.ts";

  /**
   * The Card editor of §3.3: the Card's title override and note, and in a section of its own the Item's
   * text or Target URL. Save applies everything changed as one operation; Esc and Cancel discard.
   */
  let { card, item, onclose }: { card: Card; item: Item; onclose: () => void } =
    $props();

  const store = getStore();
  const id = $props.id();
  const isUrlItem = untrack(() => item.targetUrl !== undefined);
  const before = untrack(() => item.targetUrl ?? item.text ?? "");

  let titleOverride = $state(untrack(() => card.titleOverride ?? ""));
  let note = $state(untrack(() => card.note ?? ""));
  let content = $state(before);
  let problem = $state("");
  let dialog: HTMLDialogElement | undefined = $state();

  function open(element: HTMLDialogElement): void {
    element.showModal();
  }

  /** The operations for what changed. A blank title override or note clears it. */
  function changes(next: string): Operation[] {
    const operations: Operation[] = [];
    const nextTitle = titleOverride.trim() || null;
    const nextNote = note.trim() === "" ? null : note;
    if (
      nextTitle !== (card.titleOverride ?? null) ||
      nextNote !== (card.note ?? null)
    ) {
      operations.push({
        kind: "editCard",
        cardId: card.id,
        titleOverride: nextTitle,
        note: nextNote,
      });
    }
    if (next !== before) {
      // The Item keeps its kind: a Plain-text Item stays one, whatever is typed.
      operations.push({
        kind: "editItem",
        itemId: item.id,
        ...(isUrlItem ? { targetUrl: next } : { text: next }),
      });
    }
    return operations;
  }

  function close(): void {
    dialog?.close();
    onclose();
  }

  function save(event: SubmitEvent): void {
    event.preventDefault();
    const next = content.trim();
    if (!isUrlItem && next === "") {
      problem = "An Item needs some text.";
      return;
    }
    const operations = changes(next);
    if (
      operations.length > 0 &&
      store.do({ kind: "batch", operations }) === undefined
    ) {
      // Shown here, because the app's error banner is out of reach behind the dialog.
      problem = store.error ?? "";
      store.dismissError();
      return;
    }
    close();
  }
</script>

<!-- Closing it, rather than removing it, hands the focus back to the Card. -->
<dialog
  bind:this={dialog}
  {@attach open}
  aria-labelledby="{id}-heading"
  {onclose}
>
  <form onsubmit={save}>
    <h2 id="{id}-heading">Edit card</h2>
    <label>
      Title override
      <input bind:value={titleOverride} placeholder={itemTitle(item)} />
    </label>
    <label>
      Note
      <textarea bind:value={note} rows="4"></textarea>
    </label>
    <fieldset aria-describedby="{id}-shared">
      <legend>Item</legend>
      <p id="{id}-shared">Changes to the Item show on every Board.</p>
      <label>
        {isUrlItem ? "Target URL" : "Text"}
        <input bind:value={content} />
      </label>
    </fieldset>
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
  dialog {
    box-sizing: border-box;
    width: var(--dialog-width);
    max-width: 100%;
    padding: var(--space-4);
    border: 1px solid var(--color-border);
    border-radius: var(--radius);
    color: var(--color-text);
    background: var(--color-surface);
  }

  form,
  label,
  fieldset {
    display: flex;
    flex-direction: column;
    gap: var(--space-2);
  }

  form {
    gap: var(--space-3);
  }

  textarea {
    resize: vertical;
  }

  fieldset {
    margin: 0;
    padding: var(--space-3);
    border: 1px solid var(--color-border);
    border-radius: var(--radius);
  }

  p {
    margin: 0;
  }

  fieldset p {
    color: var(--color-text-muted);
  }

  .buttons {
    display: flex;
    gap: var(--space-3);
  }
</style>
