<script lang="ts">
  import {
    isPreviewError,
    type Inspection,
    type RecordedRequest,
  } from "@sortpile/core";
  import {
    formatAge,
    formatDuration,
    metaRow,
    summaryParts,
    valueText,
  } from "./format.ts";
  import { safeHref } from "./links.ts";
  import RawBlockView from "./RawBlockView.svelte";
  import SafeLink from "./SafeLink.svelte";

  /**
   * One inspection (SPEC §16.3.4): the summary line, Result and Metadata open, Routing and Requests
   * collapsed. Everything is shown as text: page data comes from arbitrary sites.
   */
  let {
    inspection,
    oninspect,
  }: { inspection: Inspection; oninspect: (url: string) => void } = $props();

  const result = $derived(inspection.result);
  let copied = $state("");

  async function copy(): Promise<void> {
    try {
      await navigator.clipboard.writeText(JSON.stringify(inspection, null, 2));
      copied = "Copied";
    } catch {
      copied = "Couldn't copy";
    }
  }

  function requestLine(request: RecordedRequest): string {
    const status = request.status ?? "no answer";
    return `${request.method} ${status} · ${formatDuration(request.timeMs)}`;
  }
</script>

{#snippet fields(entries: [string, unknown][])}
  <dl>
    {#each entries as [name, value] (name)}
      <dt>{name}</dt>
      <dd>
        {#if typeof value === "string" && /^https?:/i.test(value)}
          <SafeLink url={value} />
        {:else}
          <span class="value">{valueText(value)}</span>
        {/if}
      </dd>
    {/each}
  </dl>
{/snippet}

<p class="summary">{summaryParts(inspection).join(" · ")}</p>
<p>
  <button type="button" onclick={copy}>Copy as JSON</button>
  <span role="status">{copied}</span>
</p>

<details class="section" open>
  <summary>Result</summary>
  {#if result.target === "item"}
    {#if isPreviewError(result.preview)}
      <p class="danger">{result.preview.error}</p>
      {#if result.preview.retryLater}<p>Retry later.</p>{/if}
    {:else}
      {@render fields(Object.entries(result.preview))}
    {/if}
    {#if result.cached !== undefined}
      <p>
        Cache entry {result.cached.key}, {formatAge(result.cached.ageMs)} old,
        {result.cached.fresh ? "fresh" : "stale"}.
      </p>
      <RawBlockView
        label="Cached entry"
        open={false}
        block={JSON.stringify(result.cached.entry)}
      />
    {/if}
    {#if result.catalog !== undefined}
      <RawBlockView
        label="Catalog match"
        block={JSON.stringify(result.catalog)}
      />
    {/if}
  {:else}
    {#each result.kinds as kind (kind.kind)}
      <h3>{kind.kind}</h3>
      {#if kind.error !== undefined}<p class="danger">{kind.error}</p>{/if}
      {#if kind.delivered !== undefined}
        <p>
          {kind.delivered} delivered{kind.total === undefined
            ? ""
            : ` of ${kind.total}`}
        </p>
      {/if}
      <ol>
        {#each kind.rows as row, index (index)}
          <li>
            {#if row.itemUrl !== undefined}
              <SafeLink url={row.itemUrl} />
            {/if}
            {#if row.itemUrl !== undefined && safeHref(row.itemUrl) !== undefined}
              <button
                type="button"
                aria-label="Inspect {row.itemUrl}"
                onclick={() => oninspect(row.itemUrl!)}
              >
                Inspect
              </button>
            {/if}
            <RawBlockView
              label="Row {index + 1}"
              open={false}
              block={JSON.stringify(row.row)}
            />
          </li>
        {/each}
      </ol>
    {/each}
  {/if}
</details>

<details class="section" open>
  <summary>Metadata</summary>
  {#if inspection.metadata.length === 0}<p>None.</p>{/if}
  {#each inspection.metadata as block, index (index)}
    <h3>
      <!-- Not "JSON": Letterboxd's feed is XML. -->
      {block.kind === "page" ? "Page" : "Data"}
      · HTTP {block.status}{block.sourceKind === undefined
        ? ""
        : ` · ${block.sourceKind}`}
    </h3>
    <p><SafeLink url={block.url} /></p>
    {#if block.kind === "page"}
      {#if block.title !== undefined}<p>Title: {block.title}</p>{/if}
      {#if block.canonical !== undefined}
        <p>Canonical: <SafeLink url={block.canonical} /></p>
      {/if}
      <details open>
        <summary>
          Meta tags ({block.meta.length}){#if block.metaTruncated}<strong>
              · cut
            </strong>{/if}
        </summary>
        <table>
          <tbody>
            {#each block.meta as tag, at (at)}
              {@const [name, value] = metaRow(tag)}
              <tr><th scope="row">{name}</th><td>{value}</td></tr>
            {/each}
          </tbody>
        </table>
      </details>
      {#each block.jsonLd as jsonLd, at (at)}
        <RawBlockView label="JSON-LD {at + 1}" block={jsonLd} />
      {/each}
    {:else}
      <RawBlockView label="Body" block={block.body} />
    {/if}
  {/each}
</details>

<details class="section">
  <summary>Routing</summary>
  {@render fields(Object.entries(inspection.routing))}
</details>

<details class="section">
  <summary>Requests ({inspection.requests.length})</summary>
  {#each inspection.requests as request, index (index)}
    <details>
      <summary>{requestLine(request)} <span>{request.url}</span></summary>
      {@render fields(
        Object.entries(request).filter(([name]) => name !== "headers"),
      )}
      <h3>Response headers</h3>
      {@render fields(Object.entries(request.headers))}
    </details>
  {/each}
</details>

<style>
  .summary,
  .section > summary {
    font-weight: var(--font-weight-bold);
  }

  .section {
    border-top: 1px solid var(--color-border);
    padding-block: var(--space-2);
  }

  p,
  h3 {
    margin-block: var(--space-2);
  }

  dl {
    display: grid;
    grid-template-columns: minmax(0, max-content) minmax(0, 1fr);
    gap: var(--space-1) var(--space-3);
    margin: var(--space-2) 0;
  }

  dt,
  th {
    color: var(--color-text-muted);
    font-weight: normal;
    text-align: start;
    vertical-align: top;
  }

  dd {
    margin: 0;
  }

  .value {
    white-space: pre-wrap;
  }

  table {
    border-collapse: collapse;
    width: 100%;
  }

  th,
  td {
    padding: var(--space-1) var(--space-2) var(--space-1) 0;
    vertical-align: top;
  }

  ol {
    padding-inline-start: var(--space-4);
  }
</style>
