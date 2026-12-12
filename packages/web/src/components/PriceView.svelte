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
        ✏︎
      </span>
    {/if}
    {#if price.stale !== undefined}
      <span class="icon" aria-hidden="true">◷</span>
    {/if}
    {price.text}
  </span>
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
    /* Clear of the Card's ✕. */
    padding-inline-end: var(--space-4);
    white-space: nowrap;
  }

  .row {
    flex-direction: row;
    align-items: baseline;
    gap: var(--space-2);
    padding-inline-end: 0;
  }

  .icon {
    margin-inline-end: var(--space-1);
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
