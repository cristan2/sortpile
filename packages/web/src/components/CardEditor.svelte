<script lang="ts">
  import {
    allUserTags,
    catalogOfType,
    fetchedCompletionTimes,
    handAddedMetadataMode,
    isUrl,
    itemTitle,
    itemTypes,
    metadataUrl,
    mergeTags,
    sourceUserTags,
    splitTags,
    CURRENCIES,
    isKnownCurrency,
    preferredCurrenciesOf,
    storeCountryOf,
    type Card,
    type CardColor,
    type Item,
    majorAmountText,
    parseMinorAmount,
    typeLabels,
    type ItemType,
    type ManualPreview,
    type MetadataMode,
    type NewManualPrice,
    type Operation,
  } from "@sortpile/core";
  import { tick, untrack } from "svelte";
  import { getInspector } from "../debug.ts";
  import { showBeside } from "../dialogPlace.ts";
  import { catalogLabels } from "../names.ts";
  import {
    bareUnreadableSite,
    FETCHING_PREVIEW,
  } from "../previews/face.svelte.ts";
  import {
    completionTimesText,
    howLongToBeatUrl,
    hoursText,
    parseHours,
  } from "../previews/completionTime.ts";
  import { cardPilesOf } from "../state/pileMarks.ts";
  import { pilesToMoveTo } from "../state/pileMoves.ts";
  import { pileName } from "../state/piles.ts";
  import { isShareLinkUrl } from "../share/encryption.ts";
  import { getStore } from "../state/store.svelte.ts";
  import ColorPicker from "./ColorPicker.svelte";
  import UserTagsField from "./UserTagsField.svelte";

  /**
   * The Card editor of §3.3: the Card's title override and note, and in a section of its own the Item's
   * text or Target URL. A Plain-text Item can be given a Target URL, which makes it a URL Item and its
   * text the title override of its Cards. A URL Item also has its overrides of the import options
   * (§5.5.3): its Type, and whether its metadata comes from its catalog entry, its own page or a custom
   * Metadata URL, and its manual preview, a title and an image typed by hand (§5.4). A game has its
   * completion times, IGDB's to read and a Manual completion time in hours (§5.8). Any Item has a
   * Manual price, an amount in major units and a currency (§5.7.4), where a blank amount clears it, and
   * its User tags (§4.3, `UserTagsField`), and an Item of an Own pile can move to another (§4.9). The Card's colour is None, a preset or a custom colour
   * (§7.7), which shows on the Card through `onpreview` before it is saved. Save applies everything
   * changed as one operation; Esc and Cancel discard.
   */
  let {
    card,
    item,
    onpreview,
    onclose,
  }: {
    card: Card;
    item: Item;
    onpreview: (color: CardColor | null) => void;
    onclose: () => void;
  } = $props();

  const store = getStore();
  /** The Own piles to choose from: the Item's, then those it can move to. None when there is no choice (§4.9). */
  const pileChoices = untrack(() => {
    const own = item.ownPileId;
    if (own === undefined) return [];
    const others = pilesToMoveTo(store.state, item.id, own);
    return others.length === 0 ? [] : [own, ...others];
  });
  const pileBefore = untrack(() => item.ownPileId);
  let ownPileId = $state(pileBefore);
  const inspector = getInspector();
  /** What "Inspect" inspects (§16.3.5): the saved Item's Metadata URL, in debug mode only. Never a Share link (§13.2.2). */
  const inspectUrl = $derived.by(() => {
    if (inspector === undefined) return undefined;
    const url = metadataUrl(item);
    return url !== undefined && isUrl(url) && !isShareLinkUrl(url)
      ? url
      : undefined;
  });
  const id = $props.id();
  /** The Piles its marks stand for, by name: a phone has no tooltips (§5.6.4). */
  const piles = $derived(cardPilesOf(store.state)(item).label);
  const isUrlItem = untrack(() => item.targetUrl !== undefined);
  const before = untrack(() => item.targetUrl ?? item.text ?? "");

  let titleOverride = $state(untrack(() => card.titleOverride ?? ""));
  let note = $state(untrack(() => card.note ?? ""));
  /** The Card colour as picked, `null` for none. */
  let color: CardColor | null = $state(untrack(() => card.color ?? null));
  /** Whether a colour was picked: the page is no longer dimmed then, so that the Card shows it. */
  let previewing = $state(false);
  let content = $state(before);
  /** The Target URL to give a Plain-text Item: blank for none. */
  let addedUrl = $state("");
  /** The Type select's value: `""` for none. */
  let type: ItemType | "" = $state(untrack(() => item.type ?? ""));
  let metadataMode: MetadataMode = $state(untrack(() => item.metadataMode));
  let customUrl = $state(untrack(() => item.customMetadataUrl ?? ""));
  let manualTitle = $state(untrack(() => item.manualPreview?.title ?? ""));
  let manualImage = $state(untrack(() => item.manualPreview?.imageUrl ?? ""));
  /** The Manual price's amount in major units, as typed: `""` for none. */
  let priceAmount = $state(
    untrack(() =>
      item.manualPrice === undefined
        ? ""
        : majorAmountText(item.manualPrice.amount, item.manualPrice.currency),
    ),
  );
  /** Its currency: the Manual price's, otherwise the Store country's. */
  let priceCurrency = $state(
    untrack(
      () =>
        item.manualPrice?.currency ??
        storeCountryOf(store.storeCountry).currency,
    ),
  );
  /** The Manual completion time in hours, as typed: `""` for none. */
  const hoursBefore = untrack(() => hoursText(item.manualCompletionTime));
  let hours = $state(hoursBefore);
  /** IGDB's completion times, which may come while the editor is open. */
  const fetchedTimes = $derived(fetchedCompletionTimes(item));
  /** The Item's own User tags as edited, and the tag typed but not added yet, which Save adds. */
  let userTags = $state(untrack(() => [...item.userTags]));
  let pendingTag = $state("");
  const sourceTags = untrack(() => sourceUserTags(item));
  /** Other Items' User tags, to suggest: read from the state when the editor opens (ADR 0002). */
  const tagSuggestions = untrack(() =>
    mergeTags(
      ...Object.values(store.state.items)
        .filter((other) => other.id !== item.id)
        .map(allUserTags),
    ).sort((a, b) => a.localeCompare(b)),
  );

  /** The value of the picker's last option, which expands it and is never a currency. */
  const MORE = "more";
  /** The Preferred currencies (§5.7.4), read when the editor opens: the picker doesn't move under the user. */
  const preferred = untrack(() => preferredCurrenciesOf(store.state.settings));
  /** The Manual price's own currency, kept in the picker though it isn't preferred. */
  const ownCurrency = untrack(() => priceCurrency);
  /** Whether "Show more currencies…" was chosen: every currency, until the editor closes. */
  let expanded = $state(false);
  /**
   * Every currency, with the price's own if the list has it not: a restored Backup may hold any
   * three-letter code, and the picker must show the currency the price is in.
   */
  const allCurrencies = isKnownCurrency(ownCurrency)
    ? CURRENCIES
    : [...CURRENCIES, ownCurrency].sort();
  /** The currencies that are not preferred, for the expanded picker. */
  const otherCurrencies = allCurrencies.filter((c) => !preferred.includes(c));
  /** The short picker's currencies: the preferred ones, then the price's own if it isn't one. */
  const shortCurrencies = [
    ...preferred,
    ...(preferred.includes(ownCurrency) ? [] : [ownCurrency]),
  ];

  async function chooseCurrency(
    event: Event & { currentTarget: HTMLSelectElement },
  ): Promise<void> {
    const select = event.currentTarget;
    if (select.value !== MORE) {
      priceCurrency = select.value;
      return;
    }
    // The option isn't a currency: the previous one stays chosen, and the picker opens again, longer.
    select.value = priceCurrency;
    expanded = true;
    await tick();
    try {
      select.showPicker?.();
    } catch {
      // Not allowed without a user gesture: the longer picker is one click away.
    }
  }

  /** The Catalog of the chosen Type (§5.5.2): `product` and `other` have none. */
  const typeCatalog = $derived(catalogOfType(type === "" ? undefined : type));
  /** The Catalog the catalog choice names: the entry's, or before any the one the Type implies. */
  const catalog = $derived(item.catalogEntry?.catalog ?? typeCatalog);
  /**
   * Whether the Item can take its catalog entry's metadata: it has one, and it is from its Type's Catalog
   * ("The Catalog is the one for the Item's Type", §5.5.3). Changing the Type keeps the entry.
   */
  const catalogUsable = $derived(
    item.catalogEntry !== undefined &&
      item.catalogEntry.catalog === typeCatalog,
  );

  /** A Type whose Catalog isn't the entry's takes its preview from its own page instead. */
  function typePicked(): void {
    if (
      !catalogUsable &&
      item.catalogEntry !== undefined &&
      metadataMode === "catalog"
    )
      metadataMode = "target";
  }
  const catalogLabel = $derived(
    catalog === undefined ? "Catalog" : catalogLabels[catalog],
  );
  /** The site whose pages can't be read, when the Item has nothing to show (§7.3). */
  const bareSite = $derived(bareUnreadableSite(item));
  let problem = $state("");
  let dialog: HTMLDialogElement | undefined = $state();

  /** The manual preview the fields hold, or null for none. A blank title with an image is kept: the image shows alone. */
  function typedPreview(): ManualPreview | null {
    const title = manualTitle.trim();
    const imageUrl = manualImage.trim();
    if (title === "" && imageUrl === "") return null;
    return { title, ...(imageUrl === "" ? {} : { imageUrl }) };
  }

  /** The Manual price the fields hold, or null for none; undefined when the amount isn't one. */
  function typedPrice(): NewManualPrice | null | undefined {
    if (priceAmount.trim() === "") return null;
    const amount = parseMinorAmount(priceAmount, priceCurrency);
    return amount === undefined
      ? undefined
      : { amount, currency: priceCurrency };
  }

  /** The Manual completion time the field holds, in seconds, or null for none; undefined when it isn't one. */
  function typedTime(): number | null | undefined {
    // Untouched, it stays as it is: the field may show it rounded.
    if (hours === hoursBefore) return item.manualCompletionTime ?? null;
    return hours.trim() === "" ? null : parseHours(hours);
  }

  /** The operations for what changed. A blank title override or note clears it. */
  function changes(next: string): Operation[] {
    const operations: Operation[] = [];
    const newUrl = isUrlItem ? "" : addedUrl.trim();
    // The Item loses its text to a new Target URL, so its Cards keep it as their title.
    const keptText = newUrl === "" ? null : next || null;
    const nextTitle = titleOverride.trim() || keptText;
    const nextNote = note.trim() === "" ? null : note;
    if (
      nextTitle !== (card.titleOverride ?? null) ||
      nextNote !== (card.note ?? null) ||
      color !== (card.color ?? null)
    ) {
      operations.push({
        kind: "editCard",
        cardId: card.id,
        titleOverride: nextTitle,
        note: nextNote,
        color,
      });
    }
    if (keptText !== null) {
      for (const other of Object.values(store.state.cards))
        if (
          other.itemId === item.id &&
          other.id !== card.id &&
          other.titleOverride === undefined
        )
          operations.push({
            kind: "editCard",
            cardId: other.id,
            titleOverride: keptText,
          });
    }
    // Untouched, it stays where another tab may have moved it meanwhile.
    if (ownPileId !== undefined && ownPileId !== pileBefore)
      operations.push({
        kind: "moveItemsToPile",
        itemIds: [item.id],
        pileId: ownPileId,
      });
    const contentChanged = next !== before || newUrl !== "";
    const nextType = type === "" ? null : type;
    const typeChanged = isUrlItem && nextType !== (item.type ?? null);
    // A new Target URL resets the mode (it drops the catalog entry), so a chosen one is sent again. An
    // untouched "Its own page" isn't: the new link may be a film's, which takes its catalog's (§5.5.3).
    // Nor is an untouched catalog mode that the old link gave: the new link gives its own.
    const modeChanged =
      isUrlItem &&
      (metadataMode !== item.metadataMode ||
        (contentChanged &&
          metadataMode !== "target" &&
          metadataMode !== handAddedMetadataMode(before)));
    const customChanged =
      isUrlItem &&
      metadataMode === "custom" &&
      customUrl.trim() !== (item.customMetadataUrl ?? "");
    const manual = typedPreview();
    const manualChanged =
      isUrlItem &&
      ((manual?.title ?? null) !== (item.manualPreview?.title ?? null) ||
        (manual?.imageUrl ?? null) !== (item.manualPreview?.imageUrl ?? null));
    const price = typedPrice() ?? null;
    const priceChanged =
      (price?.amount ?? null) !== (item.manualPrice?.amount ?? null) ||
      (price !== null && price.currency !== item.manualPrice?.currency);
    const time = typedTime() ?? null;
    const timeChanged = time !== (item.manualCompletionTime ?? null);
    const nextTags = mergeTags(userTags, splitTags(pendingTag));
    const tagsChanged =
      nextTags.length !== item.userTags.length ||
      nextTags.some((tag, index) => tag !== item.userTags[index]);
    if (
      contentChanged ||
      tagsChanged ||
      typeChanged ||
      modeChanged ||
      customChanged ||
      manualChanged ||
      priceChanged ||
      timeChanged
    ) {
      // A Plain-text Item stays one, whatever its text, unless it was given a Target URL.
      operations.push({
        kind: "editItem",
        itemId: item.id,
        ...(!contentChanged
          ? {}
          : isUrlItem
            ? { targetUrl: next }
            : newUrl !== ""
              ? { targetUrl: newUrl }
              : { text: next }),
        ...(typeChanged ? { type: nextType } : {}),
        // Before the mode, which needs it.
        ...(customChanged ? { customMetadataUrl: customUrl.trim() } : {}),
        ...(modeChanged ? { metadataMode } : {}),
        ...(manualChanged ? { manualPreview: manual } : {}),
        ...(priceChanged ? { manualPrice: price } : {}),
        ...(timeChanged ? { manualCompletionTime: time } : {}),
        ...(tagsChanged ? { userTags: nextTags } : {}),
      });
    }
    return operations;
  }

  function close(): void {
    dialog?.close();
    onclose();
  }

  /** The Inspector is behind the dialog, so it closes, but never dropping unsaved changes to do so. */
  function inspect(url: string): void {
    // `changes` leaves out an amount or a time that isn't one, which is unsaved all the same.
    if (
      typedPrice() === undefined ||
      typedTime() === undefined ||
      changes(content.trim()).length > 0
    ) {
      problem = "Save or cancel your changes before inspecting.";
      return;
    }
    close();
    inspector?.inspect(url);
  }

  function save(event: SubmitEvent): void {
    event.preventDefault();
    const next = content.trim();
    if (!isUrlItem && next === "" && addedUrl.trim() === "") {
      problem = "An Item needs some text.";
      return;
    }
    if (isUrlItem && metadataMode === "custom" && !isUrl(customUrl.trim())) {
      problem = "A custom Metadata URL starts with http:// or https://.";
      return;
    }
    if (isUrlItem && manualImage.trim() !== "" && !isUrl(manualImage.trim())) {
      problem = "A manual preview's image URL starts with http:// or https://.";
      return;
    }
    if (typedPrice() === undefined) {
      problem = `A price is an amount such as 35.99, with no more decimals than ${priceCurrency} has.`;
      return;
    }
    if (typedTime() === undefined) {
      problem =
        "A completion time is a number of hours above zero, such as 8.5.";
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
    const price = typedPrice();
    if (price) store.addPreferredCurrency(price.currency);
    close();
  }
</script>

<!-- Closing it, rather than removing it, hands the focus back to the Card. -->
<dialog
  class:previewing
  bind:this={dialog}
  {@attach showBeside}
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
    <ColorPicker
      of="card"
      {color}
      onpick={(picked) => {
        color = picked;
        previewing = true;
        onpreview(picked);
      }}
    />
    <fieldset aria-describedby="{id}-shared">
      <legend>Item</legend>
      <p id="{id}-shared">Changes to the Item show on every Board.</p>
      <p class="piles">{piles}</p>
      {#if pileChoices.length > 0}
        <label>
          Pile
          <select bind:value={ownPileId}>
            {#each pileChoices as pileId (pileId)}
              <option value={pileId}>{pileName(store.state, pileId)}</option>
            {/each}
          </select>
        </label>
      {/if}
      <label>
        {isUrlItem ? "Target URL" : "Text"}
        <input bind:value={content} />
      </label>
      {#if !isUrlItem}
        <label>
          Target URL
          <input
            bind:value={addedUrl}
            placeholder="https://…"
            aria-describedby="{id}-added-url"
          />
        </label>
        <p id="{id}-added-url">
          With one, clicking the title opens the page, and the text becomes the
          title override of each of the Item's Cards that has none.
        </p>
      {/if}
      {#if inspectUrl !== undefined}
        <button type="button" onclick={() => inspect(inspectUrl)}>
          Inspect
        </button>
      {/if}
      {#if isUrlItem}
        <label>
          Type
          <select bind:value={type} onchange={typePicked}>
            <option value="">None</option>
            {#each itemTypes as option (option)}
              <option value={option}>{typeLabels[option]}</option>
            {/each}
          </select>
        </label>
        <fieldset
          class="choice"
          aria-describedby={catalogUsable ? undefined : `${id}-catalog`}
        >
          <legend>Metadata from</legend>
          <label class="check">
            <input
              type="radio"
              bind:group={metadataMode}
              value="catalog"
              disabled={!catalogUsable}
            />
            {catalogLabel}
          </label>
          <label class="check">
            <input type="radio" bind:group={metadataMode} value="target" />
            Its own page
          </label>
          <label class="check">
            <input type="radio" bind:group={metadataMode} value="custom" />
            Custom Metadata URL
          </label>
          {#if metadataMode === "custom"}
            <input
              bind:value={customUrl}
              placeholder="https://…"
              aria-label="Custom Metadata URL"
            />
          {/if}
          {#if item.catalogEntry === undefined}
            <p id="{id}-catalog">
              {metadataMode === "catalog"
                ? "No catalog entry yet: until one is found, the preview comes from its own page."
                : "This Item has no catalog entry."}
            </p>
          {:else if !catalogUsable}
            <p id="{id}-catalog">
              Its catalog entry is from {catalogLabel}, which isn't the Catalog
              of its Type.
            </p>
          {/if}
        </fieldset>
        <fieldset class="choice">
          <legend>Manual preview</legend>
          <label>
            Preview title
            <input bind:value={manualTitle} />
          </label>
          <label>
            Preview image URL
            <input bind:value={manualImage} placeholder="https://…" />
          </label>
          <button
            type="button"
            disabled={manualTitle === "" && manualImage === ""}
            onclick={() => {
              manualTitle = "";
              manualImage = "";
            }}
          >
            Clear manual preview
          </button>
        </fieldset>
      {/if}
      {#if bareSite !== undefined}
        {#if store.isCatalogWaiting(item)}
          <p class="fetching">{FETCHING_PREVIEW}</p>
        {:else}
          <p>{bareSite.advice}</p>
        {/if}
      {/if}
      <!-- A time typed here is saved whatever the Type, so the field stays while it holds one. -->
      {#if type === "game" || item.manualCompletionTime !== undefined || hours.trim() !== ""}
        <fieldset class="choice">
          <legend>Completion time</legend>
          <p>
            {#if fetchedTimes !== undefined}
              {completionTimesText(fetchedTimes) ??
                "IGDB has no completion times for this game."}
            {:else if item.catalogEntry?.catalog !== "igdb"}
              No IGDB catalog entry, so no completion times from IGDB.
            {:else}
              No completion times from IGDB yet.
            {/if}
          </p>
          <label>
            Your time in hours
            <input bind:value={hours} inputmode="decimal" />
          </label>
          <button
            type="button"
            disabled={hours.trim() === ""}
            onclick={() => (hours = "")}
          >
            Clear your time
          </button>
          <a
            href={howLongToBeatUrl(itemTitle(item))}
            target="_blank"
            rel="noopener noreferrer"
          >
            Search HowLongToBeat
          </a>
        </fieldset>
      {/if}
      <fieldset class="choice">
        <legend>Manual price</legend>
        <div class="price">
          <label>
            Price
            <input bind:value={priceAmount} inputmode="decimal" />
          </label>
          <label>
            Currency
            {#if preferred.length === 0}
              <span
                class="info"
                role="img"
                aria-label="Set your preferred currencies in Settings to shorten this list."
                title="Set your preferred currencies in Settings to shorten this list."
              >
                ℹ
              </span>
            {/if}
            <select value={priceCurrency} onchange={chooseCurrency}>
              {#if preferred.length === 0}
                {#each allCurrencies as currency (currency)}
                  <option value={currency}>{currency}</option>
                {/each}
              {:else if expanded}
                <optgroup label="★ Preferred">
                  {#each preferred as currency (currency)}
                    <option value={currency}>{currency}</option>
                  {/each}
                </optgroup>
                {#each otherCurrencies as currency (currency)}
                  <option value={currency}>{currency}</option>
                {/each}
              {:else}
                {#each shortCurrencies as currency (currency)}
                  <option value={currency}>{currency}</option>
                {/each}
                <option value={MORE}>Show more currencies…</option>
              {/if}
            </select>
          </label>
        </div>
        <button
          type="button"
          disabled={priceAmount.trim() === ""}
          onclick={() => (priceAmount = "")}
        >
          Clear manual price
        </button>
      </fieldset>
      <UserTagsField
        bind:tags={userTags}
        bind:pending={pendingTag}
        {sourceTags}
        suggestions={tagSuggestions}
      />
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
    min-inline-size: 0;
    margin: 0;
    padding: var(--space-3);
    border: 1px solid var(--color-border);
    border-radius: var(--radius);
  }

  p {
    margin: 0;
  }

  fieldset p,
  p.fetching {
    color: var(--color-text-muted);
  }

  .piles {
    overflow-wrap: anywhere;
  }

  .choice {
    padding: 0;
    border: none;
  }

  .choice legend {
    padding: 0;
    margin-block-end: var(--space-2);
  }

  label.check {
    flex-direction: row;
    align-items: center;
  }

  .price {
    display: flex;
    gap: var(--space-3);
  }

  .info {
    cursor: help;
  }

  .price label {
    flex: 1;
    min-width: 0;
  }

  .price input,
  .price select {
    width: 100%;
    min-width: 0;
    box-sizing: border-box;
  }

  .buttons {
    display: flex;
    gap: var(--space-3);
  }
</style>
