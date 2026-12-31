<script lang="ts">
  import {
    hasTag,
    MAX_PAGE_TAG_LENGTH,
    MAX_PAGE_TAGS,
    mergeTags,
    splitTags,
  } from "@sortpile/core";

  /** User tags to give the page (SPEC §19.5.2). What is still being typed counts as one too. */

  let {
    tags = $bindable(),
    suggestions,
  }: { tags: readonly string[]; suggestions: readonly string[] } = $props();

  /** Those that were added, without the one being typed. */
  let added = $state.raw<readonly string[]>([]);
  let pending = $state("");

  function change(nextAdded: readonly string[], nextPending: string): void {
    added = nextAdded;
    pending = nextPending;
    tags = mergeTags(added, splitTags(pending)).slice(0, MAX_PAGE_TAGS);
  }

  function onkeydown(event: KeyboardEvent): void {
    // With nothing typed, Enter saves the page.
    if (event.key !== "Enter" || event.isComposing || pending.trim() === "")
      return;
    event.preventDefault();
    change(mergeTags(added, splitTags(pending)), "");
  }
</script>

<div class="tags">
  {#each added as tag (tag)}
    <span class="chip">
      {tag}
      <button
        type="button"
        class="plain"
        aria-label="Remove tag {tag}"
        onclick={() =>
          change(
            added.filter((other) => other !== tag),
            pending,
          )}
      >
        ✕
      </button>
    </span>
  {/each}
  <input
    aria-label="Add a tag"
    placeholder="Add a tag"
    list="suggested-tags"
    maxlength={MAX_PAGE_TAG_LENGTH}
    bind:value={() => pending, (text) => change(added, text)}
    {onkeydown}
  />
  <datalist id="suggested-tags">
    {#each suggestions.filter((tag) => !hasTag(added, tag)) as tag (tag)}
      <option value={tag}></option>
    {/each}
  </datalist>
</div>

<style>
  .tags {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--space-2);
  }

  .chip {
    padding-left: var(--space-2);
    border: 1px solid var(--color-border);
    border-radius: var(--radius);
    overflow-wrap: anywhere;
  }

  input {
    flex: 1;
    min-width: 0;
  }
</style>
