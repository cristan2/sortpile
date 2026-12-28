<script lang="ts">
  import {
    defaultIncludePrices,
    identityKey,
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
  import {
    PartialFetchError,
    type SourceAdapter,
    type SourceField,
    type SourceFile,
  } from "../sources/adapter.ts";
  import { adapterFor, sourceAdapters } from "../sources/adapters.ts";
  import {
    STEAM_ID_KEY,
    STEAM_PROFILE_FIELD,
  } from "../sources/steamProfile.ts";
  import { getStore, type ExportUpload } from "../state/store.svelte.ts";

  /**
   * The Add Source dialog (§4.1), also the settings of an existing Source (§7.2): kind, name, the
   * kind's fields, the import options (§5.5.3) and automatic refresh. Changing the import options in
   * the settings changes only Items added later, unless "Save and apply to all Items" is chosen: then one
   * undoable batch also gives every Item of the Pile the new options. Adding fetches first, and only a fetch that works adds the
   * Source, filled. Saving settings doesn't fetch: the Pile menu's refresh does.
   *
   * A Source read from a file (§4.4) is added from one the user picks, which suggests its name. An export that
   * holds several Sources (Letterboxd's or Goodreads', §6) offers them instead: each part ticked becomes its own Source,
   * named for them, in one step. A part that is a Source already is offered only when the export doesn't say
   * whose it is, and says so. A kind whose field has options (Open Library's shelves) adds a Source for each one
   * ticked in the same way.
   */
  const store = getStore();

  let dialog: HTMLDialogElement;
  /** The Source whose settings are open; `null` when adding. */
  let editing = $state.raw<Source | null>(null);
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
  /** The file picked, once read, and the ids of its parts ticked when it holds several Sources. */
  let picked = $state.raw<SourceFile | null>(null);
  let ticked: ReadonlySet<string> = $state.raw(new Set());
  /** What `picked` did when it was uploaded to a Pile, which it then already refreshed. */
  let refreshed: ExportUpload | null = $state.raw(null);
  /** The values ticked of the kind's field with options, when adding: each becomes its own Source. */
  let tickedOptions: ReadonlySet<string> = $state.raw(new Set());
  /** Set by "Save and apply to all Items", so that the submit also applies the import options. */
  let applyToAll = false;
  /** How many Items of the edited Source's Pile are also in other Piles. */
  let inOtherPiles = $state(0);

  const adapter: SourceAdapter | undefined = $derived(
    kind === undefined ? undefined : adapterFor(kind),
  );
  /** Whether the kind offers "Include prices": the Letterboxd kinds and the book kinds don't (§5.7.5). */
  const pricesOffered = $derived(
    kind !== undefined && offersIncludePrices(kind),
  );
  /** "Include prices" as the operations take it: left out where it isn't offered. */
  const pricesOption = $derived(pricesOffered ? { includePrices } : {});
  /** How the file to add from is read, when the dialog adds from one rather than from fields. */
  const reader = $derived(
    editing === null && adapter?.upload === true ? adapter.file : undefined,
  );
  const description = $derived(
    editing === null ? undefined : adapter?.describe?.(editing.config),
  );
  /** The kind's field whose values are ticked, when adding. */
  const optionsField = $derived(
    editing === null
      ? adapter?.fields.find((field) => field.options !== undefined)
      : undefined,
  );
  /** The parts the file offers. */
  const parts = $derived(
    picked?.holds === "several" ? picked.parts(store.state) : [],
  );
  /** How many Items a file of one Source gives: a line that repeats another gives none (§4.3). */
  const itemCount = $derived.by(() => {
    if (picked?.holds !== "one" || kind === undefined) return 0;
    const of = kind;
    return new Set(picked.rows.map((row) => identityKey(of, row))).size;
  });
  /** Whether a file still has to be picked, or a part of it ticked. */
  const nothingPicked = $derived(
    reader !== undefined &&
      (picked === null || (picked.holds === "several" && ticked.size === 0)),
  );
  /** How many Sources the dialog adds. */
  const addCount = $derived(
    optionsField === undefined ? ticked.size : tickedOptions.size,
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
    tickedOptions = new Set();
    kind = source.kind;
    config = { ...source.config };
    name = source.name;
    nameTyped = true;
    autoRefresh = source.autoRefresh;
    type = source.type;
    useSharedMetadata = source.useSharedMetadata;
    includePrices = source.includePrices;
    picked = null;
    ticked = new Set();
    inOtherPiles = itemsInOtherPiles(store.state, source.id);
    open();
  }

  /**
   * Opens on an export uploaded to refresh a Pile, to offer its parts (§4.4, §4.8). It says the Piles are already refreshed, so Cancel plainly leaves them so.
   */
  export function addFromExport(upload: ExportUpload): void {
    editing = null;
    choose(upload.file.offeredAs);
    picked = upload.file;
    refreshed = upload;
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
    // The first of a field's options starts ticked.
    const options = adapter?.fields.find((field) => field.options);
    const firstOption = options?.options?.[0]?.value;
    tickedOptions = new Set(firstOption === undefined ? [] : [firstOption]);
    if (options !== undefined && firstOption !== undefined)
      config[options.key] = firstOption;
    nameTyped = false;
    type = adapter?.itemType ?? "mixed";
    useSharedMetadata = adapter?.sharedMetadata ?? false;
    includePrices = next !== undefined && defaultIncludePrices(next);
    picked = null;
    refreshed = null;
    ticked = new Set();
    problem = "";
    suggestName();
  }

  async function pick(input: HTMLInputElement): Promise<void> {
    const file = input.files?.[0];
    picked = null;
    refreshed = null;
    ticked = new Set();
    problem = "";
    if (file === undefined || reader === undefined) return;
    busy = true;
    try {
      picked = await reader.read(file);
      if (picked.holds === "one" && !nameTyped) name = picked.name(store.state);
    } catch (error) {
      failed(error);
      // Picking the same file again, once it is fixed, is then a change the input tells about.
      input.value = "";
    } finally {
      busy = false;
    }
  }

  /** Ticks or unticks a part of the export. `ticked` is replaced whole, never changed in place. */
  function setTicked(partId: string, on: boolean): void {
    const others = [...ticked].filter((other) => other !== partId);
    ticked = new Set(on ? [...others, partId] : others);
  }

  /** Ticks or unticks a value of `optionsField`. The config holds the first one ticked, which the name follows. */
  function setOption(field: SourceField, value: string, on: boolean): void {
    const values = (field.options ?? [])
      .map((option) => option.value)
      .filter((v) => (v === value ? on : tickedOptions.has(v)));
    tickedOptions = new Set(values);
    config[field.key] = values[0] ?? "";
    suggestName();
  }

  /** The fields as typed: one config, or one for each value ticked. */
  function configsToAdd(): Record<string, string>[] {
    const field = optionsField;
    return field === undefined
      ? [{ ...config }]
      : [...tickedOptions].map((value) => ({ ...config, [field.key]: value }));
  }

  /** Adds the Source of the picked file, or one for each ticked part, in one step, and opens the first one's Pile. */
  function addFromFile(file: SourceFile): void {
    if (file.holds === "one" && name.trim() === "") return;
    const added =
      file.holds === "one"
        ? kind === undefined
          ? []
          : [{ kind, name: name.trim(), config: file.config, rows: file.rows }]
        : parts
            .filter((part) => ticked.has(part.id))
            .map((part) => ({ ...part, rows: part.rows() }));
    const operations: Operation[] = added.map((source) => ({
      kind: "addSource",
      source: {
        kind: source.kind,
        name: source.name,
        config: { ...source.config },
        type,
        useSharedMetadata,
        ...pricesOption,
      },
      rows: source.rows,
    }));
    if (operations.length === 0) return;
    addAndOpen({ kind: "batch", operations });
  }

  /**
   * Does the operation that adds Sources, opens the first one's Pile and closes the dialog. Gives the ids of the
   * Sources added, in the order they were added, or none when it did nothing: the dialog then stays open.
   */
  function addAndOpen(operation: Operation): Id[] {
    const before = new Set(Object.keys(store.state.sources));
    const done = store.do(operation);
    if (done === undefined) return [];
    const added = done.createdIds.filter(
      (id) => !before.has(id) && done.state.sources[id] !== undefined,
    );
    if (added[0] !== undefined) store.openPile(added[0]);
    dialog.close();
    return added;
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
    if (reader !== undefined) {
      if (picked !== null) {
        try {
          addFromFile(picked);
        } catch (error) {
          failed(error);
        }
      }
      return;
    }
    const trimmed = name.trim();
    const current = adapter;
    // Several Sources are named for their options, and the hidden Name field may have been left empty.
    if (current === undefined || (trimmed === "" && addCount < 2)) return;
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
      const configs = configsToAdd();
      // Every fetch must work before anything is added, so a failure adds nothing.
      const operations: Operation[] = [];
      const partials: (string | undefined)[] = [];
      for (const typed of configs) {
        const next =
          configs.length === 1
            ? await resolved(current, trimmed)
            : ((await current.resolve?.(typed)) ?? {
                config: typed,
                name: current.defaultName(typed),
              });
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
        partials.push(partial);
        operations.push({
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
      }
      const [only, ...others] = operations;
      if (only === undefined) return;
      const sourceIds = addAndOpen(
        others.length === 0 ? only : { kind: "batch", operations },
      );
      sourceIds.forEach((sourceId, i) => {
        const partial = partials[i];
        if (partial !== undefined) store.setSourceError(sourceId, partial);
      });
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
    {#if description !== undefined}
      <p class="hint">
        {description.label}: <strong>{description.value}</strong>
      </p>
    {/if}
    {#each adapter?.fields ?? [] as field (field.key)}
      {#if field.options !== undefined && editing === null}
        <fieldset>
          <legend>{field.label}</legend>
          {#each field.options as option (option.value)}
            <label class="check">
              <input
                type="checkbox"
                checked={tickedOptions.has(option.value)}
                disabled={busy}
                onchange={(event) =>
                  setOption(field, option.value, event.currentTarget.checked)}
              />
              {option.label}
            </label>
          {/each}
        </fieldset>
      {:else}
        <label>
          {field.label}
          {#if field.options !== undefined}
            <select
              disabled={busy}
              value={config[field.key] ?? ""}
              onchange={(event) => {
                config[field.key] = event.currentTarget.value;
                suggestName();
              }}
            >
              {#each field.options as option (option.value)}
                <option value={option.value}>{option.label}</option>
              {/each}
            </select>
          {:else if field.multiline}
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
      {/if}
    {/each}
    {#if reader !== undefined}
      <!-- A new input for another kind, so that it doesn't show the last one's file. -->
      {#key reader}
        <label>
          {reader.label}
          <input
            type="file"
            accept={reader.accept}
            disabled={busy}
            onchange={(event) => pick(event.currentTarget)}
          />
        </label>
      {/key}
      {#if reader.hint !== undefined && picked === null}
        <p class="hint">{reader.hint}</p>
      {/if}
    {/if}
    {#if picked?.holds === "one"}
      <p class="hint" role="status">
        {picked.detected ?? ""}
        {itemCount}
        {itemCount === 1 ? "Item" : "Items"} in this file
      </p>
    {:else if picked?.holds === "several"}
      {#if refreshed !== null}
        <p>
          {refreshed.pilesLeft > 0 ? "The Piles you chose" : "Your Piles"} are already
          refreshed from this export. Tick a {picked.partName.one} to add it as a
          Source too.
        </p>
      {/if}
      <fieldset>
        <legend>{picked.title}</legend>
        {#each parts as part (part.id)}
          <label class="check">
            <input
              type="checkbox"
              checked={ticked.has(part.id)}
              disabled={busy}
              onchange={(event) =>
                setTicked(part.id, event.currentTarget.checked)}
            />
            {part.label}{part.added === true ? ", already a Pile" : ""}
          </label>
        {:else}
          <p>
            Every {picked.partName.one} of this export is already a Source.
          </p>
        {/each}
      </fieldset>
    {/if}
    {#if reader === undefined ? tickedOptions.size < 2 : picked?.holds === "one"}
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
      Use shared metadata (TMDB for films, IGDB for games, Open Library for books)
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
          nothingPicked ||
          (optionsField !== undefined && addCount === 0)}
      >
        {#if busy}{reader !== undefined
            ? "Reading…"
            : "Fetching…"}{:else if editing !== null}Save{:else if addCount > 1}Add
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
