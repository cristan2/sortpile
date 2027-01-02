<script lang="ts">
  import {
    defaultIncludePrices,
    identityKey,
    itemsInOtherPiles,
    itemTypes,
    MAX_NAME_LENGTH,
    offersIncludePrices,
    type Id,
    typeLabels,
    type ItemType,
    type Operation,
    type OwnPile,
    type PileOptions,
    type Source,
    type SourceKind,
    type SourceRow,
  } from "@sortpile/core";
  import { tick } from "svelte";
  import { reasonOf } from "../errors.ts";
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
  import { AUTO_REFRESH_AGE_MS } from "../state/sources.ts";
  import { getStore, type ExportUpload } from "../state/store.svelte.ts";

  /**
   * The "Add pile" dialog (§4.1, §7.2), also the settings of an existing Source: kind, the kind's fields, name,
   * the import options (§5.5.3) and automatic refresh, each explained under it. Its first choice, "None (empty
   * pile)", makes an Own pile (§4.9) instead, which needs only a name and has the Type and shared metadata alone.
   * Those are also its settings, for one the user made. Changing the import options in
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
  let {
    oncreatepile,
  }: {
    /** Makes an Own pile and opens it. Called once the dialog is closed. */
    oncreatepile: (name: string, options: PileOptions) => void;
  } = $props();

  const store = getStore();

  /** The value of the choice that isn't a Source kind. */
  const EMPTY_PILE = "none";
  const EMPTY_PILE_TEXTS: Pick<SourceAdapter, "about" | "refreshes"> = {
    about: "Starts empty. You add links and text to it by hand.",
    refreshes: "Never refreshes: only you change what it holds.",
  };

  /** The groups of the Source select, by the Type the kinds bring. The kinds of no group come last, under `OTHER_KINDS`. */
  const KIND_GROUPS: readonly {
    readonly title: string;
    readonly type: ItemType;
  }[] = [
    { title: "Games", type: "game" },
    { title: "Films", type: "film" },
    { title: "Books", type: "book" },
  ];
  const OTHER_KINDS = "Anything";

  const SHARED_METADATA_ANY =
    "Shows what IGDB (games), TMDB (films) or Open Library (books) says instead of each link's own page, when it has an exact match. Letterboxd, IMDb and Goodreads links do so anyway, as those pages can't be read.";
  /** What "Use shared metadata" does (§5.5.3), by the one Type a kind brings. */
  const SHARED_METADATA: Partial<Record<ItemType, string>> = {
    game: "Shows what IGDB says about a game instead of its store page, when it has an exact match. IGDB has no Prices.",
    film: "Shows a film's poster and details from TMDB, when it has an exact match.",
    book: "Shows a book's cover and details from Open Library, when it has an exact match.",
  };

  const MS_PER_HOUR = 3_600_000;
  const AUTO_REFRESH_HOURS = AUTO_REFRESH_AGE_MS / MS_PER_HOUR;

  let dialog: HTMLDialogElement;
  let nameInput: HTMLInputElement | undefined = $state();
  /** The Source whose settings are open; `null` when adding. */
  let editing = $state.raw<Source | null>(null);
  /** The Own pile whose settings are open instead. */
  let editingPile = $state.raw<OwnPile | null>(null);
  /** The Source kind chosen; undefined for an Own pile. */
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
  /** How many Items of the edited Pile are also in other Piles. */
  let inOtherPiles = $state(0);

  const adapter: SourceAdapter | undefined = $derived(
    kind === undefined ? undefined : adapterFor(kind),
  );
  const adding = $derived(editing === null && editingPile === null);
  /** Whether the Pile, new or not, is an Own pile. */
  const ownPile = $derived(editing === null && kind === undefined);
  const texts = $derived(ownPile ? EMPTY_PILE_TEXTS : adapter);
  const sharedMetadataHint = $derived(
    (adapter?.itemType && SHARED_METADATA[adapter.itemType]) ??
      SHARED_METADATA_ANY,
  );
  /**
   * Whether Type is asked for: not for a kind that brings one Type only, as another would only keep its Items from
   * their Catalog. A Source that was given another before shows it, so that it can be put right, but not one left
   * `mixed`, as the links of such a kind imply its Type.
   */
  const typeOffered = $derived(
    adapter?.itemType === undefined ||
      (editing !== null &&
        editing.type !== "mixed" &&
        editing.type !== adapter.itemType),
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

  const groups = $derived([
    ...KIND_GROUPS.map(({ title, type }) => ({
      title,
      kinds: kinds.filter((option) => option.itemType === type),
    })),
    {
      title: OTHER_KINDS,
      kinds: kinds.filter((option) =>
        KIND_GROUPS.every(({ type }) => type !== option.itemType),
      ),
    },
  ]);

  export async function add(): Promise<void> {
    editing = null;
    editingPile = null;
    config = {};
    nameTyped = false;
    choose(undefined);
    autoRefresh = false;
    open();
    // An empty Pile needs only its name, so that it is a click, a name and Enter.
    await tick();
    nameInput?.focus();
  }

  /** Opens the settings of an Own pile the user made. */
  export function editPile(pile: OwnPile): void {
    editing = null;
    editingPile = pile;
    choose(undefined);
    name = pile.name;
    nameTyped = true;
    type = pile.type ?? "mixed";
    useSharedMetadata = pile.useSharedMetadata === true;
    inOtherPiles = itemsInOtherPiles(store.state, pile.id);
    open();
  }

  export function edit(source: Source): void {
    editing = source;
    editingPile = null;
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
    editingPile = null;
    nameTyped = false;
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
    // A name typed before the Source was chosen stays.
    nameTyped &&= name.trim() !== "";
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
    // Spaces alone pass the field's `required`. Several Sources are named for their options, and the hidden Name
    // field may have been left empty.
    if (trimmed === "" && addCount < 2) {
      problem = "Give the Pile a name.";
      return;
    }
    if (ownPile) {
      const options: PileOptions = { type, useSharedMetadata };
      if (editingPile === null) {
        dialog.close();
        oncreatepile(trimmed, options);
      } else if (savePile(editingPile.id, trimmed, options, apply))
        dialog.close();
      return;
    }
    const current = adapter;
    if (current === undefined) return;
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

  /** Saves an Own pile's settings in one step, with `all` for its Items too. Gives whether that worked. */
  function savePile(
    pileId: Id,
    newName: string,
    options: PileOptions,
    all: boolean,
  ): boolean {
    const operations: Operation[] = [
      { kind: "renamePile", pileId, name: newName },
      { kind: "setPileOptions", pileId, options },
      ...(all ? [{ kind: "applyPileOptions" as const, pileId }] : []),
    ];
    if (store.do({ kind: "batch", operations }) !== undefined) return true;
    // Another tab or Sync may have deleted the Pile. Shown here, as the app's error banner is out of reach.
    problem = store.error ?? "";
    store.dismissError();
    return false;
  }

  /** Esc. A fetch under way can't be left, or its result would land unseen. */
  function holdOpen(event: Event): void {
    if (busy) event.preventDefault();
  }
</script>

{#snippet check(
  label: string,
  checked: boolean,
  onchange: (on: boolean) => void,
  hint: string,
)}
  {@const id = `source-dialog-${label.toLowerCase().replaceAll(" ", "-")}`}
  <div class="field">
    <label class="check">
      <input
        type="checkbox"
        {checked}
        disabled={busy}
        aria-describedby={id}
        onchange={(event) => onchange(event.currentTarget.checked)}
      />
      {label}
    </label>
    <p class="hint under-check" {id}>{hint}</p>
  </div>
{/snippet}

{#snippet sourceField()}
  <div class="field">
    <label>
      Source
      <select
        value={kind ?? EMPTY_PILE}
        disabled={editing !== null || busy}
        aria-describedby="source-dialog-about"
        onchange={({ currentTarget: { value } }) =>
          choose(value === EMPTY_PILE ? undefined : (value as SourceKind))}
      >
        {#if editing === null}
          <option value={EMPTY_PILE}>None (empty pile)</option>
        {/if}
        {#each groups as group (group.title)}
          <optgroup label={group.title}>
            {#each group.kinds as option (option.kind)}
              <option value={option.kind}>{option.label}</option>
            {/each}
          </optgroup>
        {/each}
      </select>
    </label>
    <div id="source-dialog-about">
      <!-- A Source there is holds one part of what its kind brings, so its settings leave that out. -->
      {#if editing === null}
        <p class="hint">{texts?.about}</p>
      {/if}
      <p class="hint">{texts?.refreshes}</p>
    </div>
  </div>
{/snippet}

{#snippet eachOwnPile(id: string, part: string)}
  <p class="hint" {id}>Each {part} you tick becomes its own Pile.</p>
{/snippet}

<dialog
  bind:this={dialog}
  aria-labelledby="source-dialog-title"
  oncancel={holdOpen}
>
  <h2 id="source-dialog-title">
    {adding
      ? "Add pile"
      : editing === null
        ? "Pile settings"
        : "Source settings"}
  </h2>
  <form onsubmit={submit}>
    {#if editingPile === null}{@render sourceField()}{/if}
    {#if description !== undefined}
      <p class="hint">
        {description.label}: <strong>{description.value}</strong>
      </p>
    {/if}
    {#each adapter?.fields ?? [] as field (field.key)}
      {#if field.options !== undefined && editing === null}
        <fieldset aria-describedby="source-dialog-options">
          <legend>{field.label}</legend>
          {@render eachOwnPile(
            "source-dialog-options",
            field.label.toLowerCase(),
          )}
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
      <fieldset
        aria-describedby={parts.length > 0 ? "source-dialog-parts" : undefined}
      >
        <legend>{picked.title}</legend>
        {#if parts.length > 0}
          {@render eachOwnPile("source-dialog-parts", picked.partName.one)}
        {/if}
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
          bind:this={nameInput}
          bind:value={name}
          maxlength={MAX_NAME_LENGTH}
          required
          disabled={busy}
          oninput={() => (nameTyped = true)}
        />
      </label>
    {/if}
    {#if typeOffered}
      <div class="field">
        <label>
          Type
          <select
            bind:value={type}
            disabled={busy}
            aria-describedby="source-dialog-type"
          >
            {#each itemTypes as option (option)}
              <option value={option}>{typeLabels[option]}</option>
            {/each}
            {#if adapter?.itemType === undefined}
              <option value="mixed">{typeLabels.mixed}</option>
            {/if}
          </select>
        </label>
        <p class="hint" id="source-dialog-type">
          {#if adapter?.itemType === undefined}
            A hint, not a limit: it is for plain text, and for links that don't
            say what they are. You can change a link's Type in its Card's
            editor.
          {:else}
            This Source brings Items of the Type {typeLabels[adapter.itemType]}.
            With another, they get no details from their Catalog.
          {/if}
        </p>
      </div>
    {/if}
    {@render check(
      "Use shared metadata",
      useSharedMetadata,
      (on) => (useSharedMetadata = on),
      sharedMetadataHint,
    )}
    {#if pricesOffered}
      {@render check(
        "Include prices",
        includePrices,
        (on) => (includePrices = on),
        "Shows what each Item costs in its store.",
      )}
    {/if}
    {#if !adding}
      <p class="hint">
        Save keeps the Items already in this Pile as they are: these choices
        apply to Items added from now on{ownPile
          ? ", not to those moved here from another Pile"
          : ""}. “Save and apply to all Items” also applies them to the Items
        already here{typeOffered || adapter?.itemType === undefined
          ? ""
          : `, with the Type ${typeLabels[adapter.itemType]}`}, replacing
        choices made in an Item's editor{ownPile
          ? " and Types their pages gave"
          : ""}.
        {#if pricesOffered}“Include prices” takes effect at once.{/if}
        {#if inOtherPiles > 0}
          {inOtherPiles}
          {inOtherPiles === 1 ? "of its Items is" : "of its Items are"} also in another
          Pile, and change there too.
        {/if}
      </p>
    {/if}
    {#if !ownPile && adapter?.upload !== true}
      {@render check(
        "Refresh automatically",
        autoRefresh,
        (on) => (autoRefresh = on),
        `When the app opens, if the last refresh is over ${AUTO_REFRESH_HOURS} hours old.`,
      )}
    {/if}
    {#if problem !== ""}
      <p role="alert">{problem}</p>
    {/if}
    <div class="dialog-buttons">
      <button type="button" disabled={busy} onclick={() => dialog.close()}>
        Cancel
      </button>
      {#if !adding}
        <!-- Not a submit button: Enter in a field must submit with Save, the form's default button. -->
        <button
          type="button"
          disabled={busy || (adapter === undefined && !ownPile)}
          onclick={(e) => {
            applyToAll = true;
            e.currentTarget.form?.requestSubmit();
            // Still set when a field refused the submit, such as an empty Name: the next Save isn't this one.
            applyToAll = false;
          }}
        >
          Save and apply to all Items
        </button>
      {/if}
      <button
        type="submit"
        disabled={busy ||
          (adapter === undefined && !ownPile) ||
          nothingPicked ||
          (optionsField !== undefined && addCount === 0)}
      >
        {#if busy}{reader !== undefined
            ? "Reading…"
            : "Fetching…"}{:else if !adding}Save{:else if addCount > 1}Add piles{:else}Add
          pile{/if}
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

  /* A control with its explanation under it. */
  .field {
    display: flex;
    flex-direction: column;
    gap: var(--space-1);
  }

  .hint.under-check {
    margin-inline-start: calc(var(--space-4) + var(--space-2));
  }

  textarea {
    resize: vertical;
  }

  .hint {
    margin: 0;
    color: var(--color-text-muted);
    font-size: var(--font-size-small);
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
