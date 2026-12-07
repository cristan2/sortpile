<script lang="ts">
  /** Shown instead of the app when the data can't be loaded, e.g. it was saved by a newer version. */
  let { message }: { message: string } = $props();
</script>

<main class="startup-error" role="alert">
  <h1>sortpile could not load your data</h1>
  <p>{message}</p>
  <p>Nothing was changed. Reload to try again.</p>
</main>

<style>
  .startup-error {
    max-width: var(--text-max-width);
    padding: var(--space-4);
  }
</style>
