<script lang="ts">
  import {
    CARD_COLOR_PRESETS,
    isCardColorPreset,
    isCustomCardColor,
    type CardColor,
  } from "@sortpile/core";
  import { untrack } from "svelte";
  import { cardColorNames } from "../names.ts";

  /**
   * The colour picker of §7.7, for a Card, a List, a Pile or a Board: None, the presets as swatches, and Custom
   * with the browser's own colour input. It sits in a dialog's form, and a double-click on a choice submits
   * that form: the first click has picked it.
   */
  let {
    of,
    color,
    onpick,
  }: {
    /** Whose presets to show: a List's, which a Pile and a Board take too, are darker than a Card's. */
    of: "card" | "list";
    /** The colour picked now, `null` for none. */
    color: CardColor | null;
    onpick: (color: CardColor | null) => void;
  } = $props();

  /** What the custom colour input starts at when there is no custom colour yet: a mid grey. */
  const DEFAULT_CUSTOM_COLOR = "#808080";

  const id = $props.id();
  /** The colour input's value, kept while another choice is picked. */
  let customColor: CardColor = $state(
    untrack(() => (isCustomCardColor(color) ? color : DEFAULT_CUSTOM_COLOR)),
  );

  function customPicked(value: string): void {
    // The input gives lowercase `#rrggbb`; anything else is no colour to store.
    if (!isCustomCardColor(value)) return;
    customColor = value;
    onpick(value);
  }

  function save(event: MouseEvent): void {
    (event.currentTarget as Element).closest("form")?.requestSubmit();
  }
</script>

<fieldset>
  <legend>Colour</legend>
  <div class="colors">
    <!-- The double-click is a shortcut for the dialog's Save button, which the keyboard reaches. -->
    <label ondblclick={save}>
      <input
        type="radio"
        name="{id}-color"
        checked={color === null}
        onchange={() => onpick(null)}
      />
      None
    </label>
    {#each CARD_COLOR_PRESETS as preset (preset)}
      <input
        class="swatch"
        type="radio"
        name="{id}-color"
        checked={color === preset}
        onchange={() => onpick(preset)}
        ondblclick={save}
        aria-label={cardColorNames[preset]}
        title={cardColorNames[preset]}
        style="background: var(--color-{of}-{preset})"
      />
    {/each}
    <label ondblclick={save}>
      <input
        type="radio"
        name="{id}-color"
        checked={color !== null && !isCardColorPreset(color)}
        onchange={() => onpick(customColor)}
      />
      Custom
    </label>
    <input
      type="color"
      aria-label="Custom colour"
      value={customColor}
      oninput={(event) => customPicked(event.currentTarget.value)}
    />
  </div>
</fieldset>

<style>
  fieldset {
    min-inline-size: 0;
    margin: 0;
    padding: 0;
    border: none;
  }

  legend {
    padding: 0;
    margin-block-end: var(--space-2);
  }

  label {
    display: flex;
    align-items: center;
    gap: var(--space-2);
  }

  .colors {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--space-3);
  }

  /* A radio button drawn as its colour. The checked one gets an inner ring in the text colour, which
     reads on every preset, and leaves the outside to the focus outline. */
  .swatch {
    appearance: none;
    width: var(--swatch-size);
    height: var(--swatch-size);
    margin: 0;
    border: 1px solid var(--color-border);
    border-radius: var(--radius);
    cursor: pointer;
  }

  .swatch:checked {
    box-shadow: inset 0 0 0 var(--swatch-ring-width) var(--color-text);
  }

  input[type="color"] {
    width: calc(2 * var(--swatch-size));
    height: var(--swatch-size);
    padding: 0;
    border: 1px solid var(--color-border);
    border-radius: var(--radius);
  }
</style>
