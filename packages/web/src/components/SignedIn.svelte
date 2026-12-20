<script lang="ts">
  import { getStore } from "../state/store.svelte.ts";

  /**
   * The boards menu's last row (§7.10): how the person signed in, and Sign out. Nothing while access
   * control is off, or once the session has ended. Signing out is a form post, as the server takes it only from its own page, and it
   * touches nothing this browser stores.
   */
  const store = getStore();
  const access = $derived(store.access.access);
</script>

{#if access !== "open" && !store.sessionEnded}
  <div class="signed-in">
    <div class="row">
      <span>
        {access === "steam"
          ? "Signed in through Steam"
          : "Signed in with the password"}
      </span>
      <form method="post" action="/auth/sign-out">
        <button>Sign out</button>
      </form>
    </div>
    <p>Signing out keeps your boards in this browser.</p>
  </div>
{/if}

<style>
  .signed-in {
    margin-top: var(--space-2);
    padding: var(--space-2) var(--space-3) 0;
    border-top: 1px solid var(--color-border);
  }

  .row {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: var(--space-2);
  }

  p {
    margin: var(--space-1) 0 0;
    color: var(--color-text-muted);
  }
</style>
