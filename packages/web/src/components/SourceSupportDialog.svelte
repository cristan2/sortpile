<script lang="ts">
  import {
    ACTION_NAMES,
    SOURCE_SUPPORT,
    SUPPORT_NAMES,
    SUPPORT_SYMBOLS,
    type Support,
  } from "../sourceSupport.ts";

  /** Source support (§7.11): what each Source can do and how well, by category. Opened from the main menu. */
  const legend: Support[] = ["yes", "partly", "no"];

  let dialog: HTMLDialogElement;

  export function show(): void {
    dialog.showModal();
    // The focus goes to Close, at the end, which scrolls a short window past the start of the list.
    dialog.scrollTop = 0;
  }
</script>

<dialog bind:this={dialog} aria-labelledby="source-support-title">
  <h2 id="source-support-title">Source support</h2>
  <p class="legend">
    {#each legend as support (support)}
      <span class="support-{support}">
        <span aria-hidden="true">{SUPPORT_SYMBOLS[support]}</span>
        {SUPPORT_NAMES[support]}
      </span>
    {/each}
  </p>
  <table>
    {#each SOURCE_SUPPORT as category (category.title)}
      <tbody>
        <tr>
          <th class="group" colspan="2" scope="rowgroup">{category.title}</th>
        </tr>
        {#each category.sources as source (source.name)}
          <tr>
            <th scope="row">{source.name}</th>
            <td>
              <ul>
                {#each source.actions as entry (entry.action)}
                  <li class="support-{entry.support}">
                    <span class="symbol" aria-hidden="true">
                      {SUPPORT_SYMBOLS[entry.support]}
                    </span>
                    <span>
                      <span class="visually-hidden">
                        {SUPPORT_NAMES[entry.support]}:
                      </span>
                      <span class="action">{ACTION_NAMES[entry.action]}</span>
                      {#if entry.note !== undefined}
                        <span class="note">{entry.note}</span>
                      {/if}
                    </span>
                  </li>
                {/each}
              </ul>
            </td>
          </tr>
        {/each}
      </tbody>
    {/each}
  </table>
  <div class="dialog-buttons">
    <button onclick={() => dialog.close()}>Close</button>
  </div>
</dialog>

<style>
  .legend {
    display: flex;
    flex-wrap: wrap;
    gap: var(--space-3);
  }

  table {
    width: 100%;
    margin-bottom: var(--space-3);
    border-collapse: collapse;
  }

  th,
  td {
    padding: var(--space-1) var(--space-3) var(--space-1) 0;
    border-bottom: 1px solid var(--color-border);
    font-weight: normal;
    text-align: start;
    vertical-align: top;
  }

  /* A dialog breaks words anywhere, which would split a Source's name: the column takes its longest word. */
  th {
    overflow-wrap: break-word;
  }

  .group {
    padding-top: var(--space-3);
    font-weight: var(--font-weight-bold);
  }

  ul {
    margin: 0;
    padding: 0;
    list-style: none;
  }

  li {
    display: flex;
    gap: var(--space-2);
  }

  li + li {
    margin-top: var(--space-1);
  }

  .symbol {
    flex: none;
    width: 1em;
  }

  .action {
    font-weight: var(--font-weight-bold);
  }

  .note {
    display: block;
    color: var(--color-text-muted);
  }
</style>
