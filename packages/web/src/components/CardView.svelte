<script lang="ts" module>
  import { moveToPileTooltip } from "../keyboard.ts";

  /** Every Card's control has the same tooltip. */
  const controlTooltip = moveToPileTooltip(navigator.platform);
</script>

<script lang="ts">
  import {
    cardTitle,
    isCustomCardColor,
    isUrl,
    itemPreview,
    textColorOn,
    type Card,
    type CardColor,
    type Item,
  } from "@sortpile/core";
  import { countRender } from "../devCounters.ts";
  import { getDrag } from "../drag/context.ts";
  import { deleteScope, type DeleteScope } from "../keyboard.ts";
  import { cssUrl, watchImage } from "../previews/background.ts";
  import {
    factsNotes,
    hasUnknownPageType,
    bareUnreadableSite,
    noPreviewReason,
    previewFacts,
    PreviewImage,
  } from "../previews/face.svelte.ts";
  import { itemPriceFace, type PriceContext } from "../previews/price.ts";
  import type { CardPiles } from "../state/pileMarks.ts";
  import { getStore } from "../state/store.svelte.ts";
  import PriceView from "./PriceView.svelte";
  import FetchingPreview from "./FetchingPreview.svelte";
  import UnreadableChip from "./UnreadableChip.svelte";
  import TypeChip from "./TypeChip.svelte";

  /**
   * The Card face of §7.3: the badge (which is the checkbox of §7.8), the image, the title over the site
   * and rating line, and the Price on the right. The compact face is the same markup, restyled under the
   * Board's `.compact` class: the badge, the title on one line, and the final Price. Simple view
   * (`.simple`) takes the box away from that. Double-click or Enter opens the editor, Delete and the `<`
   * control move the Card back to its Pile (with Ctrl, they delete the Item), Space checks or unchecks, and
   * Esc clears the search. It drags within and between the Board's Lists (§8).
   */
  let {
    card,
    item,
    rank,
    piles,
    alsoOnBoard,
    prices,
    locked,
    listColor,
    onedit,
    ondelete,
  }: {
    card: Card;
    item: Item;
    /** The Rank on list, from 1. */
    rank: number;
    /** The Piles that hold the Item or a Duplicate of it (§5.6.4). */
    piles: CardPiles;
    /** The titles of the Lists with the Item's other Cards on this Board (§5.6.4), if any. */
    alsoOnBoard: string | undefined;
    /** What a Price is worked out from, or undefined while the Board hides prices (§5.7). */
    prices: PriceContext | undefined;
    /** Whether the Board is locked (§3.6): the Card then takes no change. */
    locked: boolean;
    /** In Simple view, its List's colour, which a Card with none of its own takes (§7.7). */
    listColor: CardColor | undefined;
    onedit: () => void;
    ondelete: (scope: DeleteScope) => void;
  } = $props();

  const store = getStore();
  const drag = getDrag();
  const id = $props.id();
  /**
   * All that the Card shows of its Card and Item, worked out as one. Each `$derived`, `{#if}` and action of
   * a Card costs about a millisecond over 1,000 Cards, so they are few (§14.1).
   */
  const face = $derived.by(() => {
    // Development only, for the tests that a change to one Card leaves the others alone (§14.1).
    countRender("card");
    const preview = itemPreview(item);
    const { targetUrl } = item;
    const { note } = card;
    const color = card.color ?? listColor;
    const bareSite = bareUnreadableSite(item);
    /** Why the Item has no preview, when it has none (§5.4). */
    const noPreview = noPreviewReason(item, store);
    const unknownPageType = hasUnknownPageType(item);
    const facts = previewFacts(item, preview);
    const notes = factsNotes(item, preview, facts);
    /** Whether the details line has a button or chip, which may take a line of its own. */
    const wraps =
      noPreview !== undefined || bareSite !== undefined || unknownPageType;
    /** Whether the details line has any of the marks most Cards have none of. */
    const marked = wraps || note !== undefined || alsoOnBoard !== undefined;
    return {
      title: cardTitle(card, item),
      // Checked again here so that no other scheme can ever become a link.
      href: targetUrl !== undefined && isUrl(targetUrl) ? targetUrl : undefined,
      imageUrl: preview.imageUrl,
      /**
       * The site label, the rating, and the completion time or runtime, as one run of text: a span apiece cost the
       * performance budget (§14.1) about 8 ms on the 1,000-Card Board.
       */
      facts,
      factsTooltip: notes.tooltip,
      factsLabel: notes.label,
      noPreview,
      bareSite,
      /** A bare Item of an unreadable site whose lookup still has an answer to wait for says so, instead of warning (§7.3). */
      fetchingBare: bareSite !== undefined && store.isCatalogWaiting(item),
      unknownPageType,
      note,
      marked,
      bodyClass: [
        "body",
        // With no text in the details line, its marks go beside the title: the Card is no taller (§5.6.4).
        ...(facts === "" && !wraps && note === undefined ? ["beside"] : []),
        ...(wraps ? ["wraps"] : []),
        ...(alsoOnBoard !== undefined ? ["twice"] : []),
      ].join(" "),
      /**
       * The Card colour (§7.7): a preset adds its class; a custom colour adds `custom` and its background
       * and text colours as custom properties. A Card with no colour gets neither. A preset that is its
       * List's adds `on-list`, and the List's shade of it as a custom property.
       */
      colorClass:
        color === undefined
          ? "card"
          : isCustomCardColor(color)
            ? "card custom"
            : card.color === undefined
              ? "card on-list"
              : `card color-${color}`,
      colorStyle: isCustomCardColor(color)
        ? `--card-bg:${color};--card-fg:${textColorOn(color)}`
        : color !== undefined && card.color === undefined
          ? `--card-bg:var(--color-list-${color})`
          : undefined,
    };
  });
  /**
   * An image that failed to load removes itself, and its slot with it. A background, not an `<img>`:
   * see `previews/background.ts`.
   */
  const image = new PreviewImage(() => face.imageUrl);
  /** The Price, when the Board shows prices (§5.7). */
  const price = $derived(
    prices && itemPriceFace(item, prices.sources, true, prices.country),
  );
  /** The Card a Placed Pile row found, highlighted until a click elsewhere or Esc (§7.2). */
  const found = $derived(store.foundCardId === card.id);

  /**
   * The Card's two actions as one. Its id never changes: the List keys its Cards by it. So only the image
   * is passed on when it changes.
   */
  function cardActions(node: HTMLElement, url: string | undefined) {
    const { onbroken } = image;
    const dragging = drag.draggable(node, {
      source: { kind: "card", cardId: card.id },
    });
    const watching = watchImage(node, { url, onbroken });
    return {
      update: (url: string | undefined) => watching.update({ url, onbroken }),
      destroy: () => {
        dragging.destroy?.();
        watching.destroy();
      },
    };
  }

  /** Whether an event came from the Card's own link or button, which act for themselves. */
  const fromControl = (event: Event) =>
    (event.target as Element).closest("a, button") !== null;

  function ondblclick(event: MouseEvent): void {
    // Two quick clicks on the badge check and uncheck.
    const onBadge = (event.target as Element).closest(".rank") !== null;
    if (!onBadge && !fromControl(event)) onedit();
  }

  function toggleChecked(): void {
    if (locked) return;
    store.do({ kind: "editCard", cardId: card.id, checked: !card.checked });
  }

  function onkeydown(event: KeyboardEvent): void {
    if (event.key === "Escape" && store.search !== "") {
      event.preventDefault();
      store.clearSearch();
    } else if (locked) {
      // The keys below change the Card. Left alone, Space scrolls the List.
      return;
    } else if (event.key === "Delete") {
      event.preventDefault();
      ondelete(deleteScope(event));
    } else if (
      event.key === " " &&
      // Only the Card's own Space: a link, button or list inside it keeps its own.
      (event.target as Element).matches(".card, .rank")
    ) {
      // Also keeps the List from scrolling.
      event.preventDefault();
      if (!event.repeat) toggleChecked();
    } else if (event.key === "Enter" && !fromControl(event)) {
      event.preventDefault();
      onedit();
    }
  }
</script>

<!-- Cards are focusable (§3.3), for the Delete key. -->
<!-- svelte-ignore a11y_no_noninteractive_tabindex, a11y_no_noninteractive_element_interactions -->
<li
  class={face.colorClass}
  style={face.colorStyle}
  tabindex="0"
  data-card-id={card.id}
  use:cardActions={face.imageUrl}
  aria-labelledby="{id}-title"
  aria-describedby="{id}-rank {id}-details{price === undefined
    ? ''
    : ` ${id}-price`}"
  class:priced={price !== undefined}
  class:found
  class:checked={card.checked}
  {ondblclick}
  {onkeydown}
>
  <!-- The badge is the checkbox (§7.8), so that a Card gets no extra element. Space reaches it through
       the Card's keydown. Its name keeps the Rank, which also describes the Card. -->
  <!-- svelte-ignore a11y_click_events_have_key_events -->
  <span
    class="rank"
    id="{id}-rank"
    role="checkbox"
    tabindex="-1"
    aria-checked={card.checked === true}
    aria-disabled={locked}
    aria-label="#{rank} Check off {face.title}"
    title={locked
      ? "Rank on list. The board is locked"
      : "Rank on list. Click or press Space to check off"}
    data-no-drag
    onclick={toggleChecked}
  >
    #{rank}
  </span>
  {#if image.url !== undefined}
    <div class="image" style:background-image={cssUrl(image.url)}></div>
  {/if}
  <div class={face.bodyClass}>
    <div class="title" id="{id}-title" title={face.title}>
      {#if face.href !== undefined}
        <a href={face.href} target="_blank" rel="noopener noreferrer">
          {face.title}
        </a>
      {:else}
        {face.title}
      {/if}
    </div>
    <div class="details" id="{id}-details">
      <!-- Named once, for a screen reader; each mark's tooltip names every Pile (§5.6.4). -->
      <span class="piles" role="img" aria-label="{piles.label}.">
        {#each piles.markColors as color, index (index)}
          <span class="mark" style:--mark-color={color} title={piles.label}
          ></span>
        {/each}
      </span>
      {#if face.facts !== ""}
        <span
          class="facts"
          role={face.factsLabel === undefined ? undefined : "img"}
          aria-label={face.factsLabel}
          title={face.factsTooltip}
        >
          {face.facts}
        </span>
      {/if}
      {#if face.marked}
        {#if face.noPreview !== undefined && locked}
          <!-- No editor to open (§3.6), so it is a mark, as on a Pile row. -->
          <span
            class="nopreview"
            role="img"
            title={face.noPreview}
            aria-label="No preview: {face.noPreview}"
          >
            no preview
          </span>
        {:else if face.noPreview !== undefined}
          <button
            class="plain nopreview"
            title={face.noPreview}
            aria-label="No preview: {face.noPreview}"
            onclick={onedit}
          >
            no preview
          </button>
        {/if}
        {#if face.fetchingBare}<FetchingPreview
          />{:else if face.bareSite}<UnreadableChip site={face.bareSite} />{/if}
        {#if face.unknownPageType && !locked}<TypeChip {item} />{/if}
        {#if face.note !== undefined}
          <span class="note" aria-hidden="true" title={face.note}>✎</span>
          <!-- Apart from the icon, so that the compact face still reads it out. -->
          <span class="visually-hidden">Note: {face.note}</span>
        {/if}
        {#if alsoOnBoard !== undefined}
          <span
            class="repeated"
            role="img"
            aria-label="Also on this Board, in: {alsoOnBoard}"
            title="also on this Board, in: {alsoOnBoard}"
          >
            ⧉
          </span>
        {/if}
      {/if}
    </div>
  </div>
  {#if price !== undefined}
    <PriceView {price} id="{id}-price" />
  {/if}
  <!-- Its symbol comes from the CSS, which turns it into ✕ while Ctrl or Cmd is held. -->
  <button
    class="plain delete"
    aria-label="Move to Pile"
    title={controlTooltip}
    onclick={(event) => ondelete(deleteScope(event))}
  ></button>
</li>

<style>
  .card {
    position: relative;
    display: flex;
    gap: var(--space-3);
    margin-top: var(--space-2);
    padding: var(--space-2) var(--space-3);
    border: 1px solid var(--color-border);
    border-radius: var(--radius);
    /* The List's own colour, but opaque: the List's hover tint (§8.10) stays behind its Cards. */
    background: var(--color-surface);
    /* Cards out of view skip their layout and paint, keeping their last height (§14.1). */
    content-visibility: auto;
    contain-intrinsic-size: auto var(--card-estimated-height);
    cursor: var(--draggable-cursor, grab);
  }

  /* The cue that the Card can be dragged: a tint over its background, whatever its colour (§8.10).
     Links and buttons keep their pointing hand. */
  .card:hover {
    box-shadow: var(--draggable-hover-shadow);
  }

  /*
   * The Card that has the focus, which the next key acts on (§7.2): also after a click, where
   * `:focus-visible` doesn't show, and while the Card's popup of Lists has the focus (`data-choosing`, set by
   * `MoveChooser`). Before the Card colours, which keep their place over this tint. No transition (§1).
   */
  .card:is(:focus-within, :global([data-choosing])) {
    background: var(--color-found-bg);
  }

  /* In Simple view, a Card with no colour of its own on a List with a preset (§7.7): it shows the List's
     colour. Painted, not transparent, for the drag ghost and the control over the Price. */
  .card.on-list {
    --color-accent: var(--color-accent-on-list);
    --color-danger: var(--color-danger-on-list);
    background: var(--card-bg);
  }

  /* The Card colour (§7.7). Before a found Card's highlight below, which replaces it while it lasts. */
  .card.color-gray {
    background: var(--color-card-gray);
  }
  .card.color-red {
    background: var(--color-card-red);
  }
  .card.color-orange {
    background: var(--color-card-orange);
  }
  .card.color-yellow {
    background: var(--color-card-yellow);
  }
  .card.color-green {
    background: var(--color-card-green);
  }
  .card.color-teal {
    background: var(--color-card-teal);
  }
  .card.color-blue {
    background: var(--color-card-blue);
  }
  .card.color-purple {
    background: var(--color-card-purple);
  }

  /*
   * A custom colour: every text and icon of the Card takes the black or white of `--card-fg`. The
   * colour tokens are redefined on the Card rather than each of its parts restyled, so that the Price
   * and anything added later follow. A hovered button keeps the Card's colour, since the theme's hover
   * grey can be the very colour of the text. A found Card's highlight below replaces it while it lasts.
   */
  .card.custom:not(.found) {
    /* The theme's accent can vanish into it. Checked or not, the outline takes the full black or white. */
    --card-outline: var(--card-fg);
    /* A band of the Card's colour around it, as its black or white can vanish into the List too. */
    --card-outline-gap: var(--space-1);
    --color-text: var(--card-fg);
    --color-text-muted: var(--card-fg);
    --color-accent: var(--card-fg);
    --color-danger: var(--card-fg);
    --color-success: var(--card-fg);
    --color-surface: var(--card-bg);
    --color-surface-hover: var(--card-bg);
    /* The hover tint goes towards the text's black or white: the theme's tint can vanish into a dark
       custom colour in the light theme, or a pale one in the dark. Set whole, since the theme's shadow
       took its tint on :root. */
    --draggable-hover-shadow: inset 0 0 0 100vmax
      color-mix(in srgb, var(--card-fg) var(--card-hover-tint-mix), transparent);
    color: var(--card-fg);
    background: var(--card-bg);
  }

  /* The band is of the Card's colour up to its edge. */
  .card.custom:not(.found):is(:focus-within, :global([data-choosing])) {
    border-color: transparent;
  }

  /* Checked on a custom colour: the Card's colour moved towards its black or white text, so it recedes. */
  .card.custom.checked:not(.found) {
    --card-checked-fg: color-mix(
      in srgb,
      var(--card-fg) var(--card-checked-mix),
      var(--card-bg)
    );
    --color-text: var(--card-checked-fg);
    --color-text-muted: var(--card-checked-fg);
    --color-accent: var(--card-checked-fg);
    --color-danger: var(--card-checked-fg);
    --color-success: var(--card-checked-fg);
    color: var(--card-checked-fg);
  }

  /* The focus ring of a link or button in the Card: the theme's colour can vanish into a custom one. */
  .card.custom:not(.found) :global(:focus-visible) {
    outline-color: var(--card-fg);
  }

  /* The outline of the focused Card, and of the one a Placed row found (§7.2). */
  .card:is(.found, :focus-within, :global([data-choosing])) {
    outline: var(--found-outline-width) solid
      var(--card-outline, var(--color-accent));
    /* Inside the Card, so that the List's scrolling box doesn't cut it. */
    outline-offset: calc(
      -1 * var(--found-outline-width) - var(--card-outline-gap, 0px)
    );
  }

  /* The found Card's tint replaces its colour while it lasts, unlike the focused Card's above. */
  .card.found {
    background: var(--color-found-bg);
  }

  .rank {
    flex: none;
    color: var(--color-text-muted);
    font-size: var(--font-size-small);
  }

  /* Only as tall as its text, so that only the badge itself checks, not the Card's whole left edge. */
  .rank {
    align-self: flex-start;
    cursor: pointer;
  }

  /*
   * On hover or focus the badge turns into a box, ticked when Checked (§7.8). It is drawn over the text,
   * which keeps its width, so that nothing moves.
   */
  .card:hover .rank,
  .card:focus-within .rank {
    position: relative;
    color: transparent;
  }

  .card:hover .rank::after,
  .card:focus-within .rank::after {
    content: "";
    position: absolute;
    top: 50%;
    left: 50%;
    box-sizing: border-box;
    width: 1.2em;
    height: 1.2em;
    translate: -50% -50%;
    border: 1px solid var(--color-text);
    border-radius: 2px;
    color: var(--color-text);
    line-height: 1;
    text-align: center;
  }

  .card:hover .rank[aria-checked="true"]::after,
  .card:focus-within .rank[aria-checked="true"]::after {
    content: "✓";
  }

  /* On a locked Board (§3.6) the badge stays the Rank, and the control below is gone. */
  :global(.board.locked) .card .rank {
    color: var(--color-text-muted);
    cursor: inherit;
  }

  :global(.board.locked) .card .rank::after {
    content: none;
  }

  :global(.board.locked) .delete {
    display: none;
  }

  /*
   * A Checked Card (§7.8): all its text struck through and muted. The colour tokens are redefined on the
   * Card, as for a custom colour above, except the accent, which the found highlight's outline keeps (§7.2).
   * The line is set on each run of text, so that the Card's control keeps none.
   */
  .card.checked {
    --color-text: var(--color-text-muted);
    --color-danger: var(--color-text-muted);
    --color-success: var(--color-text-muted);
    color: var(--color-text-muted);
  }

  .card.checked :is(.rank, .title, .details, .nopreview),
  .card.checked :global(:is(.price, .type-chip)) {
    text-decoration-line: line-through;
  }

  .card.checked a {
    color: var(--color-text-muted);
    text-decoration-line: underline line-through;
  }

  .image {
    flex: none;
    align-self: flex-start;
    width: var(--card-image-width);
    aspect-ratio: var(--card-image-ratio);
    background-position: center;
    background-size: cover;
  }

  .body {
    flex: 1;
    min-width: 0;
  }

  /* At most two lines, cut with an ellipsis; the full title is the tooltip (§7.3). */
  .title {
    display: -webkit-box;
    overflow: hidden;
    overflow-wrap: anywhere;
    -webkit-box-orient: vertical;
    -webkit-line-clamp: var(--card-title-lines);
    line-clamp: var(--card-title-lines);
  }

  /* Clear of the control: the Price when there is one, otherwise the title. A locked Board, which has no
     control, sets the room to none. */
  .card:not(.priced) .title,
  .card > :global(.price) {
    padding-inline-end: var(--card-control-room, var(--space-4));
  }

  a {
    color: var(--color-accent);
  }

  .details {
    display: flex;
    gap: var(--space-3);
    color: var(--color-text-muted);
    font-size: var(--font-size-small);
  }

  .wraps .details {
    flex-wrap: wrap;
  }

  /* Text too long for the line wraps beside the Pile marks. */
  .facts {
    min-width: 0;
    overflow-wrap: anywhere;
  }

  .beside {
    display: flex;
    align-items: flex-start;
    gap: var(--space-3);
  }

  .beside .title {
    flex: 1;
    min-width: 0;
  }

  /* What stands at the end of the title's line keeps clear of the control, in place of the title. */
  .beside .title,
  :global(.compact) .twice .title {
    --card-control-room: 0px;
  }

  /* A Price at the right keeps clear of the control itself, but not on the stacked face, where it is below. */
  .card:not(.priced) .beside .details,
  :global(.compact) .card:not(.priced) .twice .details,
  :global(.board:not(.compact) .stacked-face) .card .beside .details {
    padding-inline-end: var(
      --card-control-room,
      calc(var(--space-4) + var(--space-3))
    );
  }

  /* As tall as a line, so that they stand beside the first one. */
  .piles {
    display: flex;
    flex: none;
    align-items: center;
    height: 1lh;
    gap: var(--space-1);
  }

  .mark {
    width: var(--mark-size);
    height: var(--mark-size);
    /* Its Pile's, or else the muted text's. */
    background: var(--mark-color, currentColor);
    mask: url("../assets/logo-outline.svg") center / contain no-repeat;
    forced-color-adjust: none;
  }

  /* As all of the Card's text and icons do there (§7.7, §7.8). */
  .card.checked .mark,
  .card.custom:not(.found) .mark {
    background: currentColor;
  }

  @media (forced-colors: active) {
    /* Twice, to win over a custom colour's rule above. */
    .card.card .piles .mark {
      background: CanvasText;
    }
  }

  .nopreview {
    padding: 0;
    font-size: inherit;
    color: var(--color-danger, inherit);
  }

  .delete {
    position: absolute;
    top: var(--space-1);
    right: var(--space-1);
    padding-block: 0;
    /* The Card's own background, whether plain, a Card colour or the highlight. */
    background: inherit;
    /* Hidden by opacity, not `visibility`, so that Tab still reaches it. */
    opacity: 0;
  }

  .card:hover .delete,
  .card:focus-within .delete {
    opacity: 1;
  }

  /* Over the Price it hides, it takes the Card's hover tint too, so that it isn't a patch without it,
     and a border, so that it reads as a button. */
  .card:hover .delete {
    border-color: var(--hover-control-border);
    box-shadow: var(--draggable-hover-shadow);
  }

  /* What a click does (§3.3). `App` sets the attribute once, for every Card. */
  .delete::before {
    content: "<";
  }

  :global([data-ctrl-held]) .delete::before {
    content: "✕";
  }

  /*
   * The normal face, stacked (§7.3), on a phone or in a narrow Column: the badge in a column of its own,
   * and beside it the image, the title, the details and the Price under each other, so that a narrow List
   * leaves the title its width.
   */
  :global(.board:not(.compact) .stacked-face) .card {
    display: grid;
    grid-template-columns: auto minmax(0, 1fr);
    row-gap: var(--space-2);
    contain-intrinsic-height: auto var(--stacked-card-estimated-height);
  }

  :global(.board:not(.compact) .stacked-face) .card > .rank {
    grid-column: 1;
    grid-row: 1;
  }

  :global(.board:not(.compact) .stacked-face) .card > :is(.image, .body),
  :global(.board:not(.compact) .stacked-face) .card > :global(.price) {
    grid-column: 2;
  }

  :global(.board:not(.compact) .stacked-face) .card > .image {
    width: 100%;
    aspect-ratio: var(--stacked-image-ratio);
  }

  /* The control is in the corner: over the image, or else clear of the title. */
  :global(.board:not(.compact) .stacked-face) .card > .body > .title {
    padding-inline-end: var(--card-control-room, var(--space-4));
  }

  :global(.board:not(.compact) .stacked-face) .card > .image ~ .body > .title {
    padding-inline-end: 0;
  }

  /* Its one line of text, padding and border, times the scale the Board sets: 1, or more on a phone,
     where a finger grabs it (§7.3). */
  :global(.compact) .card {
    align-items: center;
    box-sizing: border-box;
    min-height: calc(
      var(--compact-card-scale) * (1lh + 2 * var(--space-2) + 2px)
    );
  }

  :global(.compact) .rank {
    align-self: center;
  }

  :global(.compact) .image,
  :global(.compact) .facts,
  :global(.compact) .nopreview,
  :global(.compact) .note {
    display: none;
  }

  /* The compact face has one line: the mark of a repeated Item stands at its end. */
  :global(.compact) .twice {
    display: flex;
    align-items: center;
  }

  :global(.compact) .twice .details {
    flex: none;
  }

  :global(.compact) .beside {
    gap: 0;
  }

  :global(.compact) .repeated {
    margin-inline-start: var(--space-3);
  }

  /* No Pile marks (§5.6.4), but a screen reader still reads the names. */
  :global(.compact) .piles {
    position: absolute;
    width: 1px;
    height: 1px;
    overflow: hidden;
    clip-path: inset(50%);
  }

  :global(.compact) .title {
    display: block;
    flex: 1;
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  /*
   * Simple view (§7.3): the compact face, whose rules above apply too, without the box. The background stays:
   * its own colour, its List's or the plain surface.
   */
  :global(.simple) .card {
    min-height: calc(
      var(--compact-card-scale) * (1lh + 2 * var(--simple-card-padding) + 1px)
    );
    margin-top: 0;
    padding-block: var(--simple-card-padding);
    border-width: 0 0 1px;
    border-color: color-mix(
      in srgb,
      currentColor var(--simple-card-line-mix),
      transparent
    );
    border-radius: 0;
  }

  /* Plain text until the Card is hovered or the link has the keyboard's focus. */
  :global(.simple) .card a {
    color: inherit;
    text-decoration-line: none;
  }

  :global(.simple) .card.checked a {
    text-decoration-line: line-through;
  }

  :global(.simple) .card:hover a,
  :global(.simple) .card a:focus-visible {
    color: var(--color-accent);
    text-decoration-line: underline;
  }

  :global(.simple) .card.checked:hover a,
  :global(.simple) .card.checked a:focus-visible {
    color: inherit;
    text-decoration-line: underline line-through;
  }
</style>
