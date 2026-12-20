<script lang="ts">
  import {
    defaultIncludePrices,
    itemsInOtherPiles,
    itemTypes,
    MAX_NAME_LENGTH,
    offersIncludePrices,
    type Id,
    type ItemType,
    type Operation,
    type Source,
    type SourceKind,
    type SourceRow,
  } from "@sortpile/core";
  import { reasonOf } from "../errors.ts";
  import { typeLabels } from "../names.ts";
  import { PartialFetchError, type SourceAdapter } from "../sources/adapter.ts";
  import { adapterFor, sourceAdapters } from "../sources/adapters.ts";
  import {
    STEAM_ID_KEY,
    STEAM_PROFILE_FIELD,
  } from "../sources/steamProfile.ts";
  import {
    LETTERBOXD_CONFIG,
    letterboxdRows,
    readExport,
    type LetterboxdChoice,
    type LetterboxdExport,
  } from "../sources/letterboxd/export.ts";
  import {
    isLetterboxdSource,
    newChoices,
  } from "../sources/letterboxd/refresh.ts";
  import { unzipCsvFiles } from "../sources/letterboxd/zip.ts";
  import { getStore } from "../state/store.svelte.ts";

  /**
   * The Add Source dialog (§4.1), also the settings of an existing Source (§7.2): kind, name, the
   * kind's fields, the import options (§5.5.3) and automatic refresh. Changing the import options in
   * the settings changes only Items added later, unless "Save and apply to all Items" is chosen: then one
   * undoable batch also gives every Item of the Pile the new options. Adding fetches first, and only a fetch that works adds the
   * Source, filled. Saving settings doesn't fetch: the Pile's refresh button does.
   *
   * A Letterboxd export (§6) is read from a ZIP the user picks instead: they tick its watchlist, its
   * diary and any of its lists, each of which becomes its own Source, named for them, in one step. The
   * settings of a Letterboxd Source show its member's username, which an uploaded export must match
   * and the diary's RSS feed is read for.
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
  /** The import options (§5.5.3). */
  let type: ItemType | "mixed" = $state("mixed");
  let useSharedMetadata = $state(false);
  /** "Include prices" (§5.7.5), for the kinds that offer it. */
  let includePrices = $state(false);
  let problem = $state("");
  let busy = $state(false);
  /** The Letterboxd export picked, and the paths of its files ticked. */
  let letterboxd: LetterboxdExport | null = $state.raw(null);
  let ticked: ReadonlySet<string> = $state.raw(new Set());
  /** Whether `letterboxd` is an export that already refreshed the Piles, uploaded to one of them. */
  let alreadyRefreshed = $state(false);
  /** Set by "Save and apply to all Items", so that the submit also applies the import options. */
  let applyToAll = false;
  /** How many Items of the edited Source's Pile are also in other Piles. */
  let inOtherPiles = $state(0);

  const adapter: SourceAdapter | undefined = $derived(
    kind === undefined ? undefined : adapterFor(kind),
  );
  /** Whether the kind offers "Include prices": the Letterboxd kinds don't (§5.7.5). */
  const pricesOffered = $derived(
    kind !== undefined && offersIncludePrices(kind),
  );
  /** "Include prices" as the operations take it: left out where it isn't offered. */
  const pricesOption = $derived(pricesOffered ? { includePrices } : {});
  /** Whether the dialog adds Sources from an uploaded file rather than from fields. */
  const uploading = $derived(editing === null && adapter?.upload === true);
  /** The export's files that aren't Sources yet. */
  const choices = $derived(
    letterboxd === null ? [] : newChoices(store.state, letterboxd),
  );
  /** The kinds the select offers: those that can be added, and the kind of the Source being edited. */
  const kinds = $derived(
    adapter !== undefined && !sourceAdapters.includes(adapter)
      ? [...sourceAdapters, adapter]
      : sourceAdapters,
  );

  export function add(): void {
    editing = null;
    config = {};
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
    type = source.type;
    useSharedMetadata = source.useSharedMetadata;
    includePrices = source.includePrices;
    inOtherPiles = itemsInOtherPiles(store.state, source.id);
    open();
  }

  /**
   * Opens on a Letterboxd export uploaded to refresh a Pile, to offer its files that aren't Sources yet
   * (§4.4). It says the Piles are already refreshed, so Cancel plainly leaves them so.
   */
  export function addFromExport(exp: LetterboxdExport): void {
    editing = null;
    choose("letterboxd-zip");
    letterboxd = exp;
    alreadyRefreshed = true;
    autoRefresh = false;
    open();
  }

  function open(): void {
    problem = "";
    busy = false;
    applyToAll = false;
    dialog.showModal();
  }

  function choose(next: SourceKind | undefined): void {
    kind = next;
    // A Steam Source starts with the profile that signed in, which can be replaced (§7.10). Changing from
    // one Steam kind to the other keeps the profile in the field, which may be a friend's.
    const profile =
      config[STEAM_ID_KEY] ??
      (store.access.access === "steam" ? store.access.steamId : undefined);
    config =
      profile !== undefined && adapter?.fields.includes(STEAM_PROFILE_FIELD)
        ? { [STEAM_ID_KEY]: profile }
        : {};
    nameTyped = false;
    type = adapter?.itemType ?? "mixed";
    useSharedMetadata = adapter?.sharedMetadata ?? false;
    includePrices = next !== undefined && defaultIncludePrices(next);
    letterboxd = null;
    alreadyRefreshed = false;
    ticked = new Set();
    suggestName();
  }

  async function pick(file: File | undefined): Promise<void> {
    letterboxd = null;
    alreadyRefreshed = false;
    ticked = new Set();
    problem = "";
    if (file === undefined) return;
    busy = true;
    try {
      letterboxd = readExport(
        unzipCsvFiles(new Uint8Array(await file.arrayBuffer())),
      );
    } catch (error) {
      failed(error);
    } finally {
      busy = false;
    }
  }

  /** The path in the ZIP of the file a choice reads: what identifies it among the export's choices. */
  function fileOf(choice: LetterboxdChoice): string {
    return choice.config[LETTERBOXD_CONFIG.file] ?? "";
  }

  /** Ticks or unticks a file of the export. `ticked` is replaced whole, never changed in place. */
  function setTicked(path: string, on: boolean): void {
    const others = [...ticked].filter((other) => other !== path);
    ticked = new Set(on ? [...others, path] : others);
  }

  /** Adds a Source for each ticked file of the export, in one step, and opens the first one's Pile. */
  function addFromChoices(exp: LetterboxdExport): void {
    const before = new Set(Object.keys(store.state.sources));
    const operations: Operation[] = choices
      .filter((choice) => ticked.has(fileOf(choice)))
      .map((choice) => ({
        kind: "addSource",
        source: {
          kind: choice.kind,
          name: choice.name,
          config: { ...choice.config },
          type,
          useSharedMetadata,
        },
        rows: letterboxdRows(choice.kind, choice.config, exp),
      }));
    if (operations.length === 0) return;
    const done = store.do({ kind: "batch", operations });
    if (done === undefined) return;
    const first: Id | undefined = done.createdIds.find(
      (id) => !before.has(id) && done.state.sources[id] !== undefined,
    );
    if (first !== undefined) store.openPile(first);
    dialog.close();
  }

  function suggestName(): void {
    if (!nameTyped) name = adapter?.defaultName(config) ?? "";
  }

  /** Whether the fields differ from the stored config of the Source being edited. */
  function fieldsChanged(source: Source): boolean {
    return (adapter?.fields ?? []).some(
      (field) => (config[field.key] ?? "") !== (source.config[field.key] ?? ""),
    );
  }

  /**
   * The config to store and the name to give: the adapter's resolution of the fields when it has one
   * (a suggested name only replaces one that wasn't typed), otherwise the fields as typed.
   */
  async function resolved(
    current: SourceAdapter,
    typedName: string,
  ): Promise<{ config: Source["config"]; name: string }> {
    if (current.resolve === undefined)
      return { config: { ...config }, name: typedName };
    const result = await current.resolve({ ...config });
    config = { ...result.config };
    if (!nameTyped) name = result.name;
    return { config: result.config, name: nameTyped ? typedName : result.name };
  }

  function failed(error: unknown): void {
    problem =
      error instanceof Error && error.message !== ""
        ? error.message
        : `The Source could not be fetched${reasonOf(error)}.`;
  }

  async function submit(event: SubmitEvent): Promise<void> {
    event.preventDefault();
    const apply = applyToAll;
    applyToAll = false;
    if (uploading) {
      if (letterboxd !== null) {
        try {
          addFromChoices(letterboxd);
        } catch (error) {
          failed(error);
        }
      }
      return;
    }
    const trimmed = name.trim();
    const current = adapter;
    if (current === undefined || trimmed === "") return;
    busy = true;
    problem = "";
    try {
      if (editing !== null) {
        const sourceId = editing.id;
        const next = fieldsChanged(editing)
          ? await resolved(current, trimmed)
          : { config: { ...config }, name: trimmed };
        const done = store.do({
          kind: "batch",
          operations: [
            { kind: "renameSource", sourceId, name: next.name },
            {
              kind: "setSourceOptions",
              sourceId,
              options: {
                config: { ...next.config },
                type,
                useSharedMetadata,
                ...pricesOption,
                autoRefresh,
              },
            },
            ...(apply
              ? [{ kind: "applyImportOptions" as const, sourceId }]
              : []),
          ],
        });
        if (done !== undefined) dialog.close();
        return;
      }
      const next = await resolved(current, trimmed);
      // A partial first fetch (the GOG wishlist's first page alone) still adds the Source, with its message.
      let rows: SourceRow[];
      let partial: string | undefined;
      try {
        rows = await current.fetch({ ...next.config });
      } catch (error) {
        if (!(error instanceof PartialFetchError)) throw error;
        rows = error.rows;
        partial = error.message;
      }
      const done = store.do({
        kind: "addSource",
        source: {
          kind: current.kind,
          name: next.name,
          config: { ...next.config },
          type,
          useSharedMetadata,
          ...pricesOption,
          autoRefresh,
        },
        rows,
      });
      const sourceId = done?.createdIds[0];
      if (sourceId !== undefined) {
        if (partial !== undefined) store.setSourceError(sourceId, partial);
        store.openPile(sourceId);
        dialog.close();
      }
    } catch (error) {
      failed(error);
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
        {#each kinds as option (option.kind)}
          <option value={option.kind}>{option.label}</option>
        {/each}
      </select>
    </label>
    {#if editing !== null && isLetterboxdSource(editing)}
      <p class="hint">
        Letterboxd member: <strong>
          {editing.config[LETTERBOXD_CONFIG.username] ?? "unknown"}
        </strong>
      </p>
    {/if}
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
    {#if uploading}
      <label>
        Export ZIP
        <input
          type="file"
          accept=".zip,application/zip"
          disabled={busy}
          onchange={(event) => pick(event.currentTarget.files?.[0])}
        />
      </label>
      {#if letterboxd !== null}
        {#if alreadyRefreshed}
          <p>
            Your Piles are already refreshed from this export. Tick a file to
            add it as a Source too.
          </p>
        {/if}
        <fieldset>
          <legend>Add from {letterboxd.username}'s export</legend>
          {#each choices as choice (fileOf(choice))}
            <label class="check">
              <input
                type="checkbox"
                checked={ticked.has(fileOf(choice))}
                disabled={busy}
                onchange={(event) =>
                  setTicked(fileOf(choice), event.currentTarget.checked)}
              />
              {choice.label}
            </label>
          {:else}
            <p>Every file of this export is already a Source.</p>
          {/each}
        </fieldset>
      {/if}
    {:else}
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
    {/if}
    <label>
      Type
      <select bind:value={type} disabled={busy}>
        {#each itemTypes as option (option)}
          <option value={option}>{typeLabels[option]}</option>
        {/each}
        <option value="mixed">{typeLabels.mixed}</option>
      </select>
    </label>
    <label class="check">
      <input type="checkbox" bind:checked={useSharedMetadata} disabled={busy} />
      Use shared metadata (TMDB for films, IGDB for games)
    </label>
    {#if pricesOffered}
      <label class="check">
        <input type="checkbox" bind:checked={includePrices} disabled={busy} />
        Include prices
      </label>
    {/if}
    {#if editing !== null}
      <p class="hint">
        Save keeps the Items already in this Pile as they are: Type and shared
        metadata apply to Items added from now on. “Save and apply to all Items”
        also gives every Item of this Pile this Type and metadata choice,
        replacing choices made in an Item's editor.
        {#if pricesOffered}“Include prices” takes effect at once.{/if}
        {#if inOtherPiles > 0}
          {inOtherPiles}
          {inOtherPiles === 1 ? "of its Items is" : "of its Items are"} also in another
          Pile, and change there too.
        {/if}
      </p>
    {/if}
    {#if adapter?.upload !== true}
      <label class="check">
        <input type="checkbox" bind:checked={autoRefresh} disabled={busy} />
        Refresh automatically when the app opens
      </label>
    {/if}
    {#if problem !== ""}
      <p role="alert">{problem}</p>
    {/if}
    <div class="dialog-buttons">
      <button type="button" disabled={busy} onclick={() => dialog.close()}>
        Cancel
      </button>
      {#if editing !== null}
        <!-- Not a submit button: Enter in a field must submit with Save, the form's default button. -->
        <button
          type="button"
          disabled={busy || adapter === undefined}
          onclick={(e) => {
            applyToAll = true;
            e.currentTarget.form?.requestSubmit();
          }}
        >
          Save and apply to all Items
        </button>
      {/if}
      <button
        type="submit"
        disabled={busy ||
          adapter === undefined ||
          (uploading && ticked.size === 0)}
      >
        {#if busy}{uploading
            ? "Reading…"
            : "Fetching…"}{:else if editing !== null}Save{:else if uploading && ticked.size > 1}Add
          sources{:else}Add source{/if}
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

  .hint {
    margin: 0;
    color: var(--color-text-muted);
  }

  fieldset {
    display: flex;
    flex-direction: column;
    gap: var(--space-1);
    margin: 0;
    border: 1px solid var(--color-border);
    border-radius: var(--radius);
    padding: var(--space-2) var(--space-3);
  }
</style>
