<script lang="ts">
  import {
    MAX_NAME_LENGTH,
    type Source,
    type SourceKind,
  } from "@sortpile/core";
  import { reasonOf } from "../errors.ts";
  import type { SourceAdapter } from "../sources/adapter.ts";
  import { adapterFor, sourceAdapters } from "../sources/adapters.ts";
  import { getStore } from "../state/store.svelte.ts";

  /**
   * The Add Source dialog (§4.1), also the settings of an existing Source (§7.2): kind, name, the
   * kind's fields and automatic refresh. Adding fetches first, and only a fetch that works adds the
   * Source, filled. Saving settings doesn't fetch: the Pile's refresh button does.
   */
  const store = getStore();

  let dialog: HTMLDialogElement;
  /** The Source whose settings are open; `null` when adding. */
  let editing: Source | null = $state.raw(null);
  let kind: SourceKind | undefined = $state();
  let name = $state("");
  /** Whether the name was typed rather than suggested, so changing the fields keeps it. */
  let nameTyped = $state(false);
  let config: Record<string, string> = $state({});
  let autoRefresh = $state(false);
  let problem = $state("");
  let busy = $state(false);

  const adapter: SourceAdapter | undefined = $derived(
    kind === undefined ? undefined : adapterFor(kind),
  );

  export function add(): void {
    editing = null;
    choose(sourceAdapters[0]?.kind);
    autoRefresh = false;
    open();
  }

  export function edit(source: Source): void {
    editing = source;
    kind = source.kind;
    config = { ...source.config };
    name = source.name;
    nameTyped = true;
    autoRefresh = source.autoRefresh;
    open();
  }

  function open(): void {
    problem = "";
    busy = false;
    dialog.showModal();
  }

  function choose(next: SourceKind | undefined): void {
    kind = next;
    config = {};
    nameTyped = false;
    suggestName();
  }

  function suggestName(): void {
    if (!nameTyped) name = adapter?.defaultName(config) ?? "";
  }

  async function submit(event: SubmitEvent): Promise<void> {
    event.preventDefault();
    const trimmed = name.trim();
    if (adapter === undefined || trimmed === "") return;
    if (editing !== null) {
      const sourceId = editing.id;
      const done = store.do({
        kind: "batch",
        operations: [
          { kind: "renameSource", sourceId, name: trimmed },
          {
            kind: "setSourceOptions",
            sourceId,
            options: { config: { ...config }, autoRefresh },
          },
        ],
      });
      if (done !== undefined) dialog.close();
      return;
    }
    busy = true;
    problem = "";
    try {
      const rows = await adapter.fetch({ ...config });
      const done = store.do({
        kind: "addSource",
        source: {
          kind: adapter.kind,
          name: trimmed,
          config: { ...config },
          autoRefresh,
        },
        rows,
      });
      const sourceId = done?.createdIds[0];
      if (sourceId !== undefined) {
        store.openPile(sourceId);
        dialog.close();
      }
    } catch (error) {
      problem =
        error instanceof Error && error.message !== ""
          ? error.message
          : `The Source could not be fetched${reasonOf(error)}.`;
    } finally {
      busy = false;
    }
  }

  /** Esc. A fetch under way can't be left, or its result would land unseen. */
  function holdOpen(event: Event): void {
    if (busy) event.preventDefault();
  }
</script>

<dialog
  bind:this={dialog}
  aria-labelledby="source-dialog-title"
  oncancel={holdOpen}
>
  <h2 id="source-dialog-title">
    {editing === null ? "Add source" : "Source settings"}
  </h2>
  <form onsubmit={submit}>
    <label>
      Kind
      <select
        value={kind}
        disabled={editing !== null || busy}
        onchange={(event) => choose(event.currentTarget.value as SourceKind)}
      >
        {#each sourceAdapters as option (option.kind)}
          <option value={option.kind}>{option.label}</option>
        {/each}
      </select>
    </label>
    {#each adapter?.fields ?? [] as field (field.key)}
      <label>
        {field.label}
        {#if field.multiline}
          <textarea
            rows="6"
            placeholder={field.placeholder ?? ""}
            disabled={busy}
            value={config[field.key] ?? ""}
            oninput={(event) => {
              config[field.key] = event.currentTarget.value;
              suggestName();
            }}></textarea>
        {:else}
          <input
            placeholder={field.placeholder ?? ""}
            disabled={busy}
            value={config[field.key] ?? ""}
            oninput={(event) => {
              config[field.key] = event.currentTarget.value;
              suggestName();
            }}
          />
        {/if}
      </label>
    {/each}
    <label>
      Name
      <input
        bind:value={name}
        maxlength={MAX_NAME_LENGTH}
        required
        disabled={busy}
        oninput={() => (nameTyped = true)}
      />
    </label>
    <!-- Import options (§5.5) come here in milestone F, and the duplicate option (§5.6) in G. -->
    <label class="check">
      <input type="checkbox" bind:checked={autoRefresh} disabled={busy} />
      Refresh automatically when the app opens
    </label>
    {#if problem !== ""}
      <p role="alert">{problem}</p>
    {/if}
    <div class="dialog-buttons">
      <button type="button" disabled={busy} onclick={() => dialog.close()}>
        Cancel
      </button>
      <button type="submit" disabled={busy || adapter === undefined}>
        {#if editing !== null}Save{:else if busy}Fetching…{:else}Add source{/if}
      </button>
    </div>
  </form>
</dialog>

<style>
  form {
    display: flex;
    flex-direction: column;
    gap: var(--space-3);
  }

  label {
    display: flex;
    flex-direction: column;
    gap: var(--space-1);
  }

  label.check {
    flex-direction: row;
    align-items: center;
    gap: var(--space-2);
  }

  textarea {
    resize: vertical;
  }
</style>
