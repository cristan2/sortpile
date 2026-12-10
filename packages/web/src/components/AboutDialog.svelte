<script lang="ts">
  import { version } from "@sortpile/core";
  // TMDB's own logo, from its logos page, served from this app rather than from TMDB (§1.3).
  import tmdbLogo from "../assets/tmdb-logo.svg";
  import { getStore } from "../state/store.svelte.ts";

  /** The About panel: the version, §11.2's notice, and TMDB's attribution (§1.3, ADR 0001). */
  const store = getStore();

  let dialog: HTMLDialogElement;
  let refused = $state(false);

  export async function show(): Promise<void> {
    dialog.showModal();
    try {
      refused = (await store.persisted()) === false;
    } catch (error) {
      console.error("sortpile could not read whether its data is kept.", error);
    }
  }
</script>

<dialog bind:this={dialog} aria-labelledby="about-title">
  <h2 id="about-title">About sortpile</h2>
  <p>Version {version}</p>
  <div class="attribution">
    <img src={tmdbLogo} alt="TMDB" width="120" />
    <p>
      This product uses the TMDB API but is not endorsed or certified by TMDB.
    </p>
  </div>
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

<style>
  .attribution {
    display: flex;
    align-items: center;
    gap: var(--space-3);
  }

  .attribution p {
    margin: 0;
  }
</style>
