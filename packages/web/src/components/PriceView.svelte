<script lang="ts">
  import type { PriceFace } from "../previews/price.ts";

  /**
   * An Item's Price on a Card or a Pile row (§5.7, §7.2, §7.3): the Price, with a pencil when it is the
   * Manual price and a clock when it is a stale fetched one, and its discount under it. Under a Manual
   * price, the fetched one, struck through. A Pile row (`row`) puts the discount beside the Price and
   * leaves out the fetched one, and so does the compact Card face, which leaves out the discount too.
   */
  let {
    price,
    id,
    row = false,
  }: { price: PriceFace; id?: string; row?: boolean } = $props();
</script>

<span class="price" class:row {id}>
  <span
    class="amount"
    class:stale={price.stale !== undefined}
    title={price.stale}
  >
    {#if price.manual}
      <span class="icon" role="img" aria-label="Your price" title="Your price">
        <svg
          class="pencil"
          viewBox="0 0 16 16"
          aria-hidden="true"
          focusable="false"
        >
          <path
            d="M11.5 1.5l3 3-9 9-4 1 1-4z M10.3 2.7l3 3"
            fill="none"
            stroke="currentColor"
            stroke-width="1.5"
            stroke-linejoin="round"
          />
        </svg>
      </span>
    {/if}
    {#if price.stale !== undefined}
      <span class="icon" aria-hidden="true">◷</span>
    {/if}
    {price.text}
  </span>
  {#if price.stale !== undefined}
    <span class="visually-hidden">{price.stale}</span>
  {/if}
  {#if price.discount !== undefined}
    <span class="discount">{price.discount}</span>
  {/if}
  {#if price.fetched !== undefined && !row}
    <s class="fetched" title={price.fetched.title}>{price.fetched.text}</s>
  {/if}
</span>

<style>
  .price {
    flex: none;
    display: flex;
    flex-direction: column;
    align-items: flex-end;
    white-space: nowrap;
  }

  .row {
    flex-direction: row;
    align-items: baseline;
    gap: var(--space-2);
  }

  /* On a stacked Card the Price has a row of its own (§7.3), so its parts go along it. */
  :global(.board:not(.compact) .stacked-face) .price {
    flex-flow: row wrap;
    align-items: baseline;
    column-gap: var(--space-2);
  }

  .icon {
    margin-inline-end: var(--space-1);
  }

  .pencil {
    width: 1em;
    height: 1em;
    vertical-align: -0.125em;
  }

  .stale,
  .fetched {
    color: var(--color-text-muted);
  }

  .discount,
  .fetched {
    font-size: var(--font-size-small);
  }

  .discount {
    color: var(--color-success);
  }

  :global(.compact) .price:not(.row) .discount,
  :global(.compact) .fetched {
    display: none;
  }
</style>
