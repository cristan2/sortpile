<script lang="ts">
  import { version, WELCOME_PATH } from "@sortpile/core";
  // TMDB's own logo, from its logos page, served from this app rather than from TMDB (§1.3).
  import tmdbLogo from "../assets/tmdb-logo.svg";
  import { getStore } from "../state/store.svelte.ts";
  import WhatsNewLink from "./WhatsNewLink.svelte";

  /** The About panel: the version and its notes, §11.2's notice, and TMDB's, IGDB's, Open Library's and IsThereAnyDeal's attribution (§1.3, ADR 0001). */
  const store = getStore();
  /** IsThereAnyDeal's terms ask an app to link to it (§1.3). */
  const ITAD_URL = "https://isthereanydeal.com/";
  /** Where IGDB's game data comes from, credited with a link (§1.3). */
  const IGDB_URL = "https://www.igdb.com/";
  /** Where the book data comes from, credited with a link (§1.3). */
  const OPEN_LIBRARY_URL = "https://openlibrary.org/";
  /** The project's own page (§7.10), which `landing.html` links to as well. */
  const GITHUB_URL = "https://github.com/cristan2/sortpile";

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
  <p>
    Version {version}.
    <WhatsNewLink>What's new</WhatsNewLink>
    ·
    <a href={WELCOME_PATH} target="_blank">What sortpile is</a>
  </p>
  <p>
    See the project on
    <a href={GITHUB_URL} target="_blank" rel="noreferrer">GitHub</a>.
  </p>
  <p>
    Your boards stay in this browser, unless you turn on Sync, which copies them
    to your own Dropbox. They never go to our server.
  </p>
  <div class="attribution">
    <img src={tmdbLogo} alt="TMDB" width="120" />
    <p>
      This product uses the TMDB API but is not endorsed or certified by TMDB.
    </p>
  </div>
  <p>
    Game data and catalog entries come from
    <a href={IGDB_URL} target="_blank" rel="noreferrer">IGDB</a>.
  </p>
  <p>
    Book data and catalog entries come from
    <a href={OPEN_LIBRARY_URL} target="_blank" rel="noreferrer">
      Open Library
    </a>.
  </p>
  <p>
    Prices of Humble and Fanatical games come from the API of
    <a href={ITAD_URL} target="_blank" rel="noreferrer">IsThereAnyDeal</a>.
  </p>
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
