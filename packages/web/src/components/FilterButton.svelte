<script lang="ts">
  import {
    activeFilters,
    filterFields,
    withFilterChoice,
    type Filter,
    type FilterChoice,
    type FilterField,
  } from "@sortpile/core";
  import { tick } from "svelte";
  import { dropdownStyle, onBoxMoved } from "../dropdownPlace.ts";
  import { FILTER_NAMES } from "../filterNames.ts";

  /**
   * The Filter button and its dropdown (§10.2): a row per field, with how many Items have it and a
   * segmented Off / Include / Exclude control made of radio buttons. It knows only the filter and the
   * fields there is data for, so it serves whatever holds Items. With no field to show, it is nothing.
   *
   * The dropdown is a popover: the browser closes it on Esc, which gives the focus back to the button, and
   * on a click outside, and nothing around it can clip it.
   */
  let {
    of,
    filter,
    known,
    onchange,
    ongone,
  }: {
    /** What is filtered, for the button's accessible name: "Filter My pile". */
    of: string;
    filter: Filter;
    /** The fields that some Item there has data for, each with how many have it (`knownFilterFields`). */
    known: ReadonlyMap<FilterField, number>;
    /**
     * The arrow keys pass through Include on the way to Exclude: the changes they make in one visit to a
     * field have the same `step`, for a caller that undoes them, so that one choice is undone as one.
     */
    onchange: (filter: Filter, step?: object) => void;
    /** The button went with its last field, and the focus with it: the caller gives it a place. */
    ongone: () => void;
  } = $props();

  /** The dropdown's width in px (default). */
  const WIDTH_PX = 320;

  const choices: readonly { label: string; choice: FilterChoice | null }[] = [
    { label: "Off", choice: null },
    { label: "Include", choice: "include" },
    { label: "Exclude", choice: "exclude" },
  ];

  const id = $props.id();
  let button: HTMLButtonElement | undefined = $state();
  let dropdown: HTMLElement | undefined = $state();
  let open = $state(false);
  let style = $state("");

  /** The fields active when the dropdown opened: turned off, one with no data stays until it closes, so
   * that its row doesn't vanish under the pointer or the focus. */
  let kept: ReadonlySet<FilterField> = $state.raw(new Set());
  const active = $derived(activeFilters(filter));
  const rows = $derived(
    filterFields.filter(
      (field) =>
        known.has(field) || filter?.[field] !== undefined || kept.has(field),
    ),
  );

  /** The focus's visit to a field's control: what the arrow keys change in it is one step. */
  let visit: object = {};
  /** Whether an arrow key is what makes the next change. */
  let byArrow = false;

  function onradiokeydown(event: KeyboardEvent): void {
    byArrow =
      event.key.startsWith("Arrow") &&
      !(event.altKey || event.ctrlKey || event.metaKey);
  }

  function onradioblur(event: FocusEvent): void {
    const choices = (event.currentTarget as Element).closest(".choices");
    if (!choices?.contains(event.relatedTarget as Node | null)) visit = {};
  }

  function choose(field: FilterField, choice: FilterChoice | null): void {
    onchange(
      withFilterChoice(filter, field, choice),
      byArrow ? visit : undefined,
    );
    byArrow = false;
  }

  /** Focuses the button, e.g. when what had the focus is gone. With no button, the caller places the focus. */
  export function focus(): void {
    if (rows.length === 0) ongone();
    else button?.focus();
  }

  function place(): void {
    if (button !== undefined) style = dropdownStyle(button, WIDTH_PX);
  }

  $effect(() => (open ? onBoxMoved(place) : undefined));

  function onbeforetoggle(event: ToggleEvent): void {
    open = event.newState === "open";
    kept = new Set(open ? active.map(([field]) => field) : []);
    if (open) place();
    else if (rows.length === 0) void giveFocusAway();
  }

  /** The dropdown closed and took the button with it. A click outside may have moved the focus already. */
  async function giveFocusAway(): Promise<void> {
    await tick();
    if (document.activeElement === document.body) ongone();
  }

  function focusFirst(): void {
    dropdown?.querySelector<HTMLElement>("input:checked")?.focus();
  }

  async function clear(): Promise<void> {
    onchange(null);
    // "Clear filters" is gone now, and the focus with it.
    await tick();
    focusFirst();
  }
</script>

{#if rows.length > 0}
  <button bind:this={button} popovertarget="{id}-dropdown">
    Filter <span class="visually-hidden">{of}</span>
    {#if active.length > 0}({active.length}){/if}
  </button>
  <div
    id="{id}-dropdown"
    class="dropdown"
    popover="auto"
    role="group"
    aria-label="Filters"
    data-no-drag
    {style}
    bind:this={dropdown}
    {onbeforetoggle}
    ontoggle={(event) => {
      if (event.newState === "open") focusFirst();
    }}
  >
    {#each rows as field (field)}
      <div class="row">
        <span id="{id}-{field}">{FILTER_NAMES[field]}</span>
        <span
          class="count"
          id="{id}-{field}-count"
          title="How many Items here have it"
        >
          {known.get(field) ?? 0}<span class="visually-hidden"> have it</span>
        </span>
        <div
          class="choices"
          role="radiogroup"
          aria-labelledby="{id}-{field}"
          aria-describedby="{id}-{field}-count"
        >
          {#each choices as { label, choice } (label)}
            <label>
              <input
                type="radio"
                class="visually-hidden"
                name="{id}-{field}"
                checked={(filter?.[field] ?? null) === choice}
                onkeydown={onradiokeydown}
                onblur={onradioblur}
                onchange={() => choose(field, choice)}
              />
              {label}
            </label>
          {/each}
        </div>
      </div>
    {/each}
    {#if filter !== null}
      <button class="plain clear" onclick={clear}>Clear filters</button>
    {/if}
  </div>
{/if}

<style>
  /* Placed by `place`, in place of the browser's centring of a popover. */
  .dropdown {
    position: fixed;
    inset: auto;
    box-sizing: border-box;
    margin: 0;
    padding: var(--space-3);
    overflow-y: auto;
    overscroll-behavior: contain;
    border: 1px solid var(--color-border);
    border-radius: var(--radius);
    background: var(--color-surface);
    color: var(--color-text);
  }

  .row {
    display: flex;
    align-items: center;
    gap: var(--space-2);
    padding-block: var(--space-1);
  }

  .count {
    flex: 1;
    /* For the hidden words, which are placed. */
    position: relative;
    color: var(--color-text-muted);
    font-size: var(--font-size-small);
  }

  .choices {
    display: flex;
    flex: none;
    border: 1px solid var(--color-border);
    border-radius: var(--radius);
  }

  /* The hidden radio button is placed in its label, so focusing it doesn't scroll the dropdown. */
  label {
    position: relative;
    display: flex;
    align-items: center;
    padding: var(--space-1) var(--space-3);
    cursor: pointer;
  }

  label + label {
    border-inline-start: 1px solid var(--color-border);
  }

  label:hover {
    background: var(--color-surface-hover);
  }

  label:has(:checked) {
    background: var(--color-accent);
    color: var(--color-surface);
  }

  label:has(:focus-visible) {
    outline: 2px solid var(--color-focus);
    outline-offset: 1px;
    /* Over its neighbours, which would cover the outline's sides. */
    z-index: 1;
  }

  .clear {
    padding-inline: 0;
    text-decoration: underline;
  }

  /* Easier to tap, with six rows still in the dropdown's height. */
  :global([data-phone]) label {
    min-height: var(--phone-filter-height);
  }
</style>
