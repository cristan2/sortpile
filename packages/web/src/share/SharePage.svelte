<script lang="ts">
  import {
    MemoryStorage,
    WELCOME_PATH,
    createIdGenerator,
  } from "@sortpile/core";
  import TmdbAttribution from "../components/TmdbAttribution.svelte";
  import { memoryDeviceStorage } from "../deviceStorage.ts";
  import { phone } from "../phone.ts";
  import { AppStore } from "../state/store.svelte.ts";
  import { openShare, type OpenedShare } from "./openShare.ts";
  import SharedBoard from "./SharedBoard.svelte";
  import { sharedState } from "./sharedState.ts";

  /**
   * A Share link's page (§13.4): the shared Board, or why there is none, over a line that says how long the
   * link works. The theme follows the viewer's system, as nothing here sets another.
   */

  /** The width of TMDB's logo, in px: smaller than in About, as it shows under every shared Board (default). */
  const TMDB_LOGO_WIDTH = 80;

  /** Undefined until the link has opened once: a try again keeps the page as it is meanwhile. */
  let opened: OpenedShare | undefined = $state.raw();
  let opening = $state(false);
  /**
   * The app's own store, on storage that lasts as long as the page (§13.4.1). Nothing here calls what makes it
   * ask the server.
   */
  const store = $derived(
    opened?.status === "open"
      ? new AppStore(
          sharedState(opened.copy, location.hostname),
          new MemoryStorage(),
          {
            newId: createIdGenerator((count) =>
              crypto.getRandomValues(new Uint8Array(count)),
            ),
            now: () => Date.now(),
          },
          () => Promise.resolve(undefined),
          memoryDeviceStorage(),
        )
      : undefined,
  );

  async function open(): Promise<void> {
    if (opening) return;
    opening = true;
    opened = await openShare(location);
    opening = false;
  }
  void open();

  $effect(() => {
    document.documentElement.toggleAttribute("data-phone", phone.current);
  });

  const day = (time: number) =>
    new Date(time).toLocaleDateString(undefined, { dateStyle: "medium" });
  const minute = (time: number) =>
    new Date(time).toLocaleString(undefined, {
      dateStyle: "medium",
      timeStyle: "short",
    });
</script>

<div class="page">
  {#if store !== undefined}
    <SharedBoard {store} />
  {:else}
    <main>
      <!-- Always there, so that a screen reader reads out the text put in it. -->
      <p role="status">{opening ? "Opening the shared board…" : ""}</p>
      {#if opened?.status === "unreachable"}
        <p role="alert">
          The sortpile server can't be reached right now, so this board can't be
          shown.
        </p>
        <button onclick={() => void open()}>Try again</button>
      {:else if opened?.status === "gone"}
        <p role="alert">This link has expired or was deleted.</p>
      {/if}
    </main>
  {/if}
  <footer>
    {#if opened?.status === "open"}
      <p>
        Shared copy from {day(opened.createdAt)}, available until {minute(
          opened.expiresAt,
        )}
      </p>
    {/if}
    <p><a href={WELCOME_PATH}>Made with sortpile</a></p>
    <div class="attribution">
      <TmdbAttribution logoWidth={TMDB_LOGO_WIDTH} />
    </div>
  </footer>
</div>

<style>
  .page {
    display: flex;
    flex-direction: column;
    /* Without a phone browser's own bars, which would cover the footer. */
    height: 100dvh;
  }

  main {
    display: flex;
    flex: 1;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: var(--space-4);
    padding: var(--space-4);
    font-size: var(--font-size-title);
    text-align: center;
  }

  footer {
    display: flex;
    flex: none;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--space-1) var(--space-4);
    padding: var(--space-2) var(--space-3);
    border-top: 1px solid var(--color-border);
    background: var(--color-surface);
    color: var(--color-text-muted);
    font-size: var(--font-size-small);
  }

  p {
    margin: 0;
  }

  a {
    color: var(--color-accent);
  }

  .attribution {
    margin-inline-start: auto;
  }

  :global([data-phone]) .attribution {
    margin-inline-start: 0;
  }
</style>
