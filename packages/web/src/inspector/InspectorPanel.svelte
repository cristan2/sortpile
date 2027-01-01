<script lang="ts">
  import { STORE_COUNTRIES, type SourceKind } from "@sortpile/core";
  import { dragEdge, keyedWidth } from "../panelResize.ts";
  import InspectionView from "./InspectionView.svelte";
  import type { Inspector } from "./inspector.svelte.ts";
  import {
    clampInspectorWidth,
    INSPECTOR_WIDTH_DEFAULT,
    INSPECTOR_WIDTH_MAX,
    INSPECTOR_WIDTH_MIN,
    loadInspectorWidth,
    saveInspectorWidth,
  } from "./width.ts";

  /**
   * The Inspector (SPEC §16.3), on the right of the Lists, taking its width from them. It stays mounted
   * while collapsed, so what it shows is still there when it opens again.
   */
  let { inspector }: { inspector: Inspector } = $props();

  let width = $state(loadInspectorWidth());
  let aside: HTMLElement | undefined = $state();
  let token = $state("");

  /** The picked kind while the link supports it; "" for every kind. */
  const kind = $derived(
    inspector.kinds.find((k) => k === inspector.kindChoice) ?? "",
  );

  function setWidth(next: number): void {
    width = clampInspectorWidth(next);
    saveInspectorWidth(width);
  }

  /** Drags the panel's left edge: the right one stays where it is. */
  function startResize(event: PointerEvent): void {
    if (aside === undefined) return;
    const right = aside.getBoundingClientRect().right;
    dragEdge(event, (x) => setWidth(right - x));
  }

  function resizeByKey(event: KeyboardEvent): void {
    const limits = { min: INSPECTOR_WIDTH_MIN, max: INSPECTOR_WIDTH_MAX };
    const next = keyedWidth(event, width, limits, "ArrowLeft");
    if (next !== undefined) setWidth(next);
  }

  function submit(event: SubmitEvent): void {
    event.preventDefault();
    void inspector.run();
  }

  function submitToken(event: SubmitEvent): void {
    event.preventDefault();
    inspector.setToken(token);
    token = "";
  }
</script>

<aside
  class="inspector"
  aria-label="Inspector"
  hidden={!inspector.open}
  style:width="{width}px"
  bind:this={aside}
>
  <!-- svelte-ignore a11y_no_noninteractive_tabindex, a11y_no_noninteractive_element_interactions -->
  <div
    class="resize"
    role="separator"
    aria-orientation="vertical"
    aria-label="Resize Inspector"
    aria-valuemin={INSPECTOR_WIDTH_MIN}
    aria-valuemax={INSPECTOR_WIDTH_MAX}
    aria-valuenow={width}
    tabindex="0"
    title="Drag to resize; double-click to reset"
    onpointerdown={startResize}
    onkeydown={resizeByKey}
    ondblclick={() => setWidth(INSPECTOR_WIDTH_DEFAULT)}
  ></div>
  <div class="content">
    <div class="bar">
      <h2>Inspector</h2>
      <button
        class="plain"
        aria-label="Hide Inspector"
        title="Hide Inspector"
        onclick={() => (inspector.open = false)}
      >
        »
      </button>
    </div>
    {#if inspector.needsToken}
      <form onsubmit={submitToken}>
        <label>
          Debug token
          <input bind:value={token} type="password" autocomplete="off" />
        </label>
        <button type="submit">Use token</button>
      </form>
    {/if}
    <form onsubmit={submit}>
      <label>
        Link
        <input bind:value={inspector.link} placeholder="https://…" />
      </label>
      <label>
        Store country
        <select
          value={inspector.country}
          onchange={(event) =>
            (inspector.countryChoice = event.currentTarget.value)}
        >
          {#each STORE_COUNTRIES as country (country.code)}
            <option value={country.code}>{country.name}</option>
          {/each}
        </select>
      </label>
      {#if inspector.kinds.length > 0}
        <label>
          Source kind
          <select
            value={kind}
            onchange={(event) =>
              (inspector.kindChoice =
                (event.currentTarget.value as SourceKind) || undefined)}
          >
            <option value="">Every kind</option>
            {#each inspector.kinds as option (option)}
              <option value={option}>{option}</option>
            {/each}
          </select>
        </label>
      {/if}
      <button type="submit" disabled={inspector.link.trim() === ""}>
        Inspect
      </button>
    </form>
    {#if inspector.running}
      <p role="status">Inspecting…</p>
    {/if}
    {#if inspector.problem !== undefined}
      <p class="danger" role="alert">{inspector.problem.text}</p>
      <!-- After any problem: a token no header can carry fails before the server sees it. -->
      {#if inspector.typedToken}
        {#if inspector.problem.off}
          <p>A wrong token gets the same answer.</p>
        {/if}
        <button type="button" onclick={() => inspector.forgetToken()}>
          Change token
        </button>
      {/if}
    {/if}
    {#if inspector.inspection !== undefined}
      {#key inspector.inspection}
        <InspectionView
          inspection={inspector.inspection}
          oninspect={(url) => inspector.inspect(url)}
        />
      {/key}
    {/if}
  </div>
</aside>

<style>
  .inspector {
    display: flex;
    grid-area: inspector;
    flex-direction: column;
    box-sizing: border-box;
    position: relative;
    min-height: 0;
    border-inline-start: 1px solid var(--color-border);
    background: var(--color-surface);
  }

  .inspector[hidden] {
    display: none;
  }

  .resize {
    position: absolute;
    top: 0;
    bottom: 0;
    left: calc(-1 * var(--resize-handle-width) / 2);
    z-index: var(--z-handle);
    width: var(--resize-handle-width);
    cursor: col-resize;
    touch-action: none;
  }

  .resize:hover,
  .resize:focus-visible {
    background: var(--color-border);
  }

  /* Its own scrolling box, so the separator isn't clipped or scrolled away. */
  .content {
    flex: 1;
    min-height: 0;
    padding: var(--space-3);
    overflow: auto;
    overflow-wrap: anywhere;
  }

  .content :global(pre) {
    max-height: var(--raw-block-max-height);
    margin: var(--space-2) 0;
    padding: var(--space-2);
    overflow: auto;
    border: 1px solid var(--color-border);
    border-radius: var(--radius);
    white-space: pre-wrap;
    font-size: var(--font-size-small);
  }

  .bar {
    display: flex;
    align-items: center;
    justify-content: space-between;
  }

  form,
  label {
    display: flex;
    flex-direction: column;
    gap: var(--space-2);
  }

  form {
    margin-block: var(--space-3);
  }
</style>
