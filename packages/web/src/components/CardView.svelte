<script lang="ts">
  import { cardTitle, isUrl, type Card, type Item } from "@sortpile/core";

  /**
   * The Card face of §7.3. The compact face is the same markup, restyled under the Board's `.compact`
   * class: the title on one line, and the badge. Double-click or Enter opens the editor, Delete deletes.
   */
  let {
    card,
    item,
    rank,
    onedit,
    ondelete,
  }: {
    card: Card;
    item: Item;
    /** The Rank on list, from 1. */
    rank: number;
    onedit: () => void;
    ondelete: () => void;
  } = $props();

  const title = $derived(cardTitle(card, item));
  const preview = $derived(item.preview);
  const imageUrl = $derived(
    item.manualPreview?.imageUrl ?? item.preview?.imageUrl,
  );
  // Checked again here so that no other scheme can ever become a link.
  const href = $derived(
    item.targetUrl !== undefined && isUrl(item.targetUrl)
      ? item.targetUrl
      : undefined,
  );

  /** Whether an event came from the Card's own link or button, which act for themselves. */
  const fromControl = (event: Event) =>
    (event.target as Element).closest("a, button") !== null;

  function ondblclick(event: MouseEvent): void {
    if (!fromControl(event)) onedit();
  }

  function onkeydown(event: KeyboardEvent): void {
    if (event.key === "Delete") {
      event.preventDefault();
      ondelete();
    } else if (event.key === "Enter" && !fromControl(event)) {
      event.preventDefault();
      onedit();
    }
  }
</script>

<!-- Cards are focusable (§3.3), for the Delete key. -->
<!-- svelte-ignore a11y_no_noninteractive_tabindex, a11y_no_noninteractive_element_interactions -->
<li class="card" tabindex="0" aria-label={title} {ondblclick} {onkeydown}>
  {#if imageUrl !== undefined}
    <img class="image" src={imageUrl} alt="" loading="lazy" />
  {/if}
  <div class="body">
    <div class="title">
      {#if href !== undefined}
        <a {href} target="_blank" rel="noopener">{title}</a>
      {:else}
        {title}
      {/if}
    </div>
    <div class="details">
      <span class="rank" title="Rank on list">#{rank}</span>
      {#if preview?.site}
        <span class="site">{preview.site}</span>
      {/if}
      {#if preview?.rating !== undefined}
        <span class="rating">★ {preview.rating}</span>
      {/if}
      {#if card.note !== undefined}
        <span class="note" role="img" aria-label="Has a note" title={card.note}>
          ✎
        </span>
      {/if}
    </div>
  </div>
  <button class="plain delete" aria-label="Delete card" onclick={ondelete}>
    ✕
  </button>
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
  }

  .image {
    flex: none;
    align-self: flex-start;
    width: var(--card-image-width);
    aspect-ratio: var(--card-image-ratio);
    object-fit: cover;
  }

  .body {
    flex: 1;
    min-width: 0;
  }

  .title {
    /* Clear of the ✕. */
    padding-inline-end: var(--space-4);
    overflow-wrap: anywhere;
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

  .delete {
    position: absolute;
    top: var(--space-1);
    right: var(--space-1);
    padding-block: 0;
    background: var(--color-surface);
    /* Hidden by opacity, not `visibility`, so that Tab still reaches it. */
    opacity: 0;
  }

  .card:hover .delete,
  .card:focus-within .delete {
    opacity: 1;
  }

  :global(.compact) .card {
    align-items: center;
  }

  :global(.compact) .image,
  :global(.compact) .site,
  :global(.compact) .rating,
  :global(.compact) .note {
    display: none;
  }

  :global(.compact) .body {
    display: flex;
    align-items: baseline;
    gap: var(--space-2);
  }

  :global(.compact) .title {
    flex: 1;
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  /* The badge leads the line, clear of the ✕. */
  :global(.compact) .details {
    order: -1;
  }
</style>
