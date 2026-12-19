<script lang="ts">
  import { helpGroups } from "../help.ts";

  /** Help (§7.9): the shortcuts and gestures, by group. Opened from the boards menu or with `?`. */
  const groups = helpGroups(navigator.platform);

  let dialog: HTMLDialogElement;

  export function show(): void {
    dialog.showModal();
    // The focus goes to Close, at the end, which scrolls a short window past the start of the list.
    dialog.scrollTop = 0;
  }
</script>

<dialog bind:this={dialog} aria-labelledby="help-title">
  <h2 id="help-title">Help</h2>
  <table>
    {#each groups as group (group.title)}
      <tbody>
        <tr>
          <th class="group" colspan="2" scope="rowgroup">{group.title}</th>
        </tr>
        {#each group.rows as row (row.does)}
          <tr>
            <th scope="row"><kbd>{row.keys}</kbd></th>
            <td>{row.does}</td>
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

  .group {
    padding-top: var(--space-3);
    font-weight: var(--font-weight-bold);
  }

  kbd {
    font-family: inherit;
  }
</style>
