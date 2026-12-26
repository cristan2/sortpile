<script lang="ts">
  import { itemPreview, itemTitle, type Item } from "@sortpile/core";
  import { PreviewImage } from "../previews/face.svelte.ts";

  /** One Item the add box's dropdown suggests (§7.4): image, title, and the List that holds it when Placed. */
  let {
    id,
    item,
    placedIn,
    active,
    onpick,
  }: {
    /** The option's element id, which the box names while it is selected. */
    id: string;
    item: Item;
    /** The title of the List whose Card places the Item on this Board; none when it isn't Placed. */
    placedIn: string | undefined;
    active: boolean;
    onpick: () => void;
  } = $props();

  const title = $derived(itemTitle(item));
  const preview = $derived(itemPreview(item));
  const image = new PreviewImage(() => preview.imageUrl);
  const imageUrl = $derived(image.url);
</script>

<!-- The keys are the box's, which keeps the focus. -->
<!-- svelte-ignore a11y_click_events_have_key_events -->
<div
  {id}
  class="option"
  class:active
  class:placed={placedIn !== undefined}
  role="option"
  aria-selected={active}
  tabindex="-1"
  {title}
  onclick={onpick}
>
  <span class="image">
    {#if imageUrl !== undefined}
      <img
        src={imageUrl}
        alt=""
        loading="lazy"
        decoding="async"
        onerror={image.onerror}
      />
    {/if}
  </span>
  <span class="title">{title}</span>
  {#if placedIn !== undefined}
    <span class="in">in {placedIn}</span>
  {/if}
</div>

<style>
  .option {
    display: flex;
    align-items: center;
    gap: var(--space-2);
    padding: var(--space-1) var(--space-2);
    border-radius: var(--radius);
    cursor: pointer;
  }

  .option:hover {
    background: var(--color-surface-hover);
  }

  .option.active {
    outline: 2px solid var(--color-focus);
    outline-offset: -2px;
    background: var(--color-surface-hover);
  }

  .image {
    flex: none;
    width: var(--pile-image-width);
    aspect-ratio: var(--card-image-ratio);
  }

  img {
    width: 100%;
    height: 100%;
    object-fit: cover;
  }

  .title,
  .in {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .title {
    flex: 1;
    min-width: 0;
  }

  .in {
    flex: none;
    max-width: 40%;
    font-size: var(--font-size-small);
  }

  .placed {
    color: var(--color-text-muted);
  }

  .placed img {
    opacity: var(--placed-image-opacity);
  }

  :global([data-phone]) .option {
    min-height: var(--phone-row-min-height);
  }

  /* A phone's List is narrow: the title takes two lines, and the room of a missing picture. */
  :global([data-phone]) .title {
    display: -webkit-box;
    -webkit-box-orient: vertical;
    -webkit-line-clamp: var(--card-title-lines);
    line-clamp: var(--card-title-lines);
    overflow-wrap: anywhere;
    white-space: normal;
  }

  :global([data-phone]) .image:not(:has(img)) {
    display: none;
  }
</style>
