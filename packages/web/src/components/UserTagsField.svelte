<script lang="ts">
  import { hasTag, mergeTags, splitTags } from "@sortpile/core";

  /**
   * The Item editor's User tags (§3.3, §4.3): the Item's own as chips the user removes, a text input that
   * adds one or several (comma-separated) on Enter or with Add, and the tags its Sources delivered, shown
   * apart and not editable. The input suggests the tags other Items have, from the state (ADR 0002).
   */
  let {
    tags = $bindable(),
    pending = $bindable(),
    sourceTags,
    suggestions,
  }: {
    /** The Item's own User tags, as edited. */
    tags: string[];
    /** What the input holds and isn't added yet: Save adds it too. */
    pending: string;
    /** The tags its Sources delivered, each once. */
    sourceTags: readonly string[];
    /** Tags to suggest: other Items'. */
    suggestions: readonly string[];
  } = $props();

  const id = $props.id();
  /** The Sources' tags the Item doesn't also have as its own: those show once, as its own. */
  const shownSourceTags = $derived(
    sourceTags.filter((tag) => !hasTag(tags, tag)),
  );
  const offered = $derived(
    suggestions.filter((tag) => !hasTag(tags, tag) && !hasTag(sourceTags, tag)),
  );

  function add(): void {
    const added = splitTags(pending);
    if (added.length > 0) tags = mergeTags(tags, added);
    pending = "";
  }

  function remove(tag: string): void {
    tags = tags.filter((t) => t !== tag);
  }

  function onkeydown(event: KeyboardEvent): void {
    // An Enter that ends an IME composition commits the text; it doesn't add it yet.
    if (event.key !== "Enter" || event.isComposing) return;
    // Enter adds the tag rather than saving the editor.
    event.preventDefault();
    add();
  }
</script>

<fieldset class="tags">
  <legend>User tags</legend>
  {#if tags.length > 0}
    <ul aria-label="Your tags">
      {#each tags as tag (tag)}
        <li class="chip">
          <span class="tag">{tag}</span>
          <button
            type="button"
            aria-label="Remove tag {tag}"
            onclick={() => remove(tag)}
          >
            ✕
          </button>
        </li>
      {/each}
    </ul>
  {/if}
  <div class="add">
    <input
      bind:value={pending}
      {onkeydown}
      list="{id}-suggestions"
      aria-label="New tag"
      placeholder="Add a tag"
    />
    <button type="button" disabled={pending.trim() === ""} onclick={add}>
      Add
    </button>
  </div>
  <datalist id="{id}-suggestions">
    {#each offered as tag (tag)}
      <option value={tag}></option>
    {/each}
  </datalist>
  {#if shownSourceTags.length > 0}
    <p id="{id}-source">From its Sources, changed only there:</p>
    <ul aria-labelledby="{id}-source">
      {#each shownSourceTags as tag (tag)}
        <li class="chip">{tag}</li>
      {/each}
    </ul>
  {/if}
</fieldset>

<style>
  .tags {
    padding: 0;
    border: none;
  }

  legend {
    padding: 0;
    margin-block-end: var(--space-2);
  }

  ul {
    display: flex;
    flex-wrap: wrap;
    gap: var(--space-2);
    margin: 0;
    padding: 0;
    list-style: none;
  }

  .chip {
    display: inline-flex;
    align-items: center;
    gap: var(--space-1);
    padding: 0 var(--space-2);
    border: 1px solid var(--color-border);
    border-radius: var(--radius);
  }

  .chip button {
    padding: 0;
    border: none;
    background: none;
    color: inherit;
    cursor: pointer;
  }

  .add {
    display: flex;
    gap: var(--space-2);
  }

  .add input {
    flex: 1;
  }
</style>
