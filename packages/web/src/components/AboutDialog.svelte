<script lang="ts">
  import { version } from "@sortpile/core";
  import { getPersisted } from "../state/persisted.ts";

  /** The About panel: the version, and §11.2's notice. The films milestone adds TMDB attribution (§1.3). */
  const persisted = getPersisted();

  let dialog: HTMLDialogElement;
  let refused = $state(false);

  export async function show(): Promise<void> {
    dialog.showModal();
    try {
      refused = (await persisted()) === false;
    } catch (error) {
      console.error("sortpile could not read whether its data is kept.", error);
    }
  }
</script>

<dialog bind:this={dialog} aria-labelledby="about-title">
  <h2 id="about-title">About sortpile</h2>
  <p>Version {version}</p>
  {#if refused}
    <p>
      This browser did not agree to keep your data, so it may delete it, for
      example when disk space runs low. Download a backup regularly.
    </p>
  {/if}
  <div class="dialog-buttons">
    <button onclick={() => dialog.close()}>Close</button>
  </div>
</dialog>
