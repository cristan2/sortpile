<script lang="ts">
  import {
    DEFAULT_SHARE_CHOICES,
    DEFAULT_SHARE_LIFETIME,
    makeSharedCopy,
    shareLifetimes,
    type Id,
    type ShareChoices,
    type ShareLifetime,
  } from "@sortpile/core";
  import { tick } from "svelte";
  import { SessionEndedError } from "../access/access.ts";
  import { reasonOf } from "../errors.ts";
  import { countOf, displayName } from "../names.ts";
  import { ShareError } from "../share/client.ts";
  import { shareLinkUrl, ShareTooLargeError } from "../share/encryption.ts";
  import type { RememberedLink } from "../share/rememberedLinks.ts";
  import { getShareLinks } from "../share/shareLinks.ts";
  import { lifetimeLabels, MS_PER_MINUTE, timeLeft } from "../share/text.ts";
  import { getStore } from "../state/store.svelte.ts";
  import { timeText } from "../sync/text.ts";

  /**
   * The share dialog (§13.5): what a link to the open Board would show and to whom, before it is made; then
   * the link; and the Board's links that still work. `show` opens it.
   */
  const store = getStore();
  const links = getShareLinks();
  const id = $props.id();

  let dialog: HTMLDialogElement;
  let closeButton: HTMLButtonElement;
  let copyButton: HTMLButtonElement | undefined = $state();

  /** The Board being shared while the dialog is open, or null. */
  let boardId: Id | null = $state(null);
  let choices: ShareChoices = $state.raw(DEFAULT_SHARE_CHOICES);
  let lifetime: ShareLifetime = $state(DEFAULT_SHARE_LIFETIME);
  /** Counts the times it opened: what ends after the dialog closed says nothing in the next one. */
  let opening = 0;
  /** The dialog can't be left while a link is made, or it would go unseen. */
  let making = $state(false);
  /** The id of the link just made. */
  let madeId: string | null = $state(null);
  /** What went wrong, and whether signing in again helps. */
  let problem: { message: string; signIn?: true } | null = $state.raw(null);
  /** The link copied last, and whether the browser let it be. */
  let copied: { id: string; done: boolean } | null = $state.raw(null);
  /** The links being deleted. */
  let deleting: readonly string[] = $state.raw([]);
  let now = $state(Date.now());

  const board = $derived(
    boardId === null ? undefined : store.state.boards[boardId],
  );
  /** What the link would hold, counted in the copies themselves, so that the dialog can't say otherwise. */
  const counts = $derived.by(() => {
    if (board === undefined) return { lists: 0, shown: 0, all: 0 };
    const count = (hiddenCards: boolean) =>
      makeSharedCopy(store.state, board.id, { ...choices, hiddenCards })
        .columns.flatMap((column) => column.lists)
        .reduce((sum, list) => sum + list.cards.length, 0);
    return {
      lists: board.columns.flatMap((column) => column.listIds).length,
      shown: count(false),
      all: count(true),
    };
  });
  const hidden = $derived(counts.all - counts.shown);
  const shared = $derived(choices.hiddenCards ? counts.all : counts.shown);
  /** The Board's links that still work. `now` drops one that ends while the dialog is open. */
  const working = $derived(
    boardId === null
      ? []
      : links.of(boardId).filter(({ expiresAt }) => expiresAt > now),
  );
  /** The link just made, unless it has ended or another tab has deleted it. */
  const made = $derived(working.find((link) => link.id === madeId));
  const others = $derived(working.filter((link) => link.id !== madeId));
  const choosing = $derived(madeId === null && counts.all > 0);

  /** How often the time left is counted again *(default)*. */
  const TIME_LEFT_REFRESH_MS = MS_PER_MINUTE;

  $effect(() => {
    if (boardId === null) return;
    const timer = setInterval(() => (now = Date.now()), TIME_LEFT_REFRESH_MS);
    return () => clearInterval(timer);
  });

  // Another tab may take the Board away.
  $effect(() => {
    if (boardId !== null && board === undefined && !making) dialog.close();
  });

  export async function show(target: Id): Promise<void> {
    opening++;
    boardId = target;
    madeId = null;
    problem = null;
    copied = null;
    choices = DEFAULT_SHARE_CHOICES;
    lifetime = DEFAULT_SHARE_LIFETIME;
    now = Date.now();
    // Rendered first, so that the focus goes to its first control. On a phone that can be below the first
    // lines, which the focus then scrolls away.
    await tick();
    dialog.showModal();
    dialog.scrollTop = 0;
  }

  function onclose(): void {
    boardId = null;
    opening++;
  }

  async function make(): Promise<void> {
    if (board === undefined || making) return;
    const during = opening;
    making = true;
    problem = null;
    try {
      const link = await links.make(store.state, board.id, choices, lifetime);
      if (during !== opening) return;
      madeId = link.id;
      now = Date.now();
      await tick();
      copyButton?.focus();
      dialog.scrollTop = 0;
    } catch (error) {
      const what = problemOf(error);
      if (during === opening) problem = what;
    } finally {
      making = false;
    }
  }

  function problemOf(error: unknown): { message: string; signIn?: true } {
    if (error instanceof SessionEndedError)
      return {
        message: "Your session has ended, so the link was not made.",
        signIn: true,
      };
    if (error instanceof ShareTooLargeError)
      return {
        message:
          "This Board is too large to share. Filter it to share fewer Cards, or move some Lists to another Board.",
      };
    if (error instanceof ShareError) return { message: error.message };
    console.error("sortpile could not make a Share link.", error);
    return { message: `The link could not be made${reasonOf(error)}.` };
  }

  const urlOf = (link: RememberedLink) =>
    shareLinkUrl(location.origin, link.id, link.key);

  async function copy(link: RememberedLink): Promise<void> {
    try {
      await navigator.clipboard.writeText(urlOf(link));
      copied = { id: link.id, done: true };
    } catch {
      copied = { id: link.id, done: false };
    }
  }

  async function remove(link: RememberedLink): Promise<void> {
    if (deleting.includes(link.id)) return;
    const during = opening;
    deleting = [...deleting, link.id];
    problem = null;
    try {
      await links.delete(link);
      if (during !== opening) return;
      if (madeId === link.id) madeId = null;
      // The button that had the focus is gone.
      await tick();
      if (!dialog.contains(document.activeElement)) closeButton.focus();
    } catch (error) {
      if (during !== opening) return;
      problem = {
        message:
          error instanceof ShareError
            ? `The link was not deleted. ${error.message}`
            : `The link was not deleted${reasonOf(error)}.`,
      };
    } finally {
      deleting = deleting.filter((other) => other !== link.id);
    }
  }

  /** Esc. Stopped at the key as well, since a browser may not let a second `cancel` be prevented. */
  function holdOpen(event: Event): void {
    if (making) event.preventDefault();
  }
</script>

<svelte:window
  onkeydown={(event) => {
    if (event.key === "Escape") holdOpen(event);
  }}
/>

<!-- `aria-disabled`, not `disabled`, on what is pressed to ask the server, which would lose the focus. -->
{#snippet actions(link: RememberedLink, name: string)}
  <div class="actions">
    {#if link.id === madeId}
      <button bind:this={copyButton} onclick={() => copy(link)}>
        Copy link
      </button>
    {:else}
      <button aria-label="Copy {name}" onclick={() => copy(link)}>
        Copy
      </button>
    {/if}
    <button
      class="danger"
      aria-label="Delete {name}"
      aria-disabled={deleting.includes(link.id)}
      onclick={() => remove(link)}
    >
      Delete
    </button>
    <span role="status">
      {#if copied?.id === link.id}
        {copied.done ? "Copied" : "Your browser didn’t let it be copied."}
      {/if}
    </span>
  </div>
  {#if link.id === madeId || (copied?.id === link.id && !copied.done)}
    <!-- To copy by hand, or to check. -->
    <input
      class="url"
      readonly
      aria-label="Share link"
      value={urlOf(link)}
      onfocus={(event) => event.currentTarget.select()}
    />
  {/if}
{/snippet}

<dialog
  bind:this={dialog}
  aria-labelledby="{id}-title"
  oncancel={holdOpen}
  {onclose}
>
  {#if board !== undefined}
    <h2 id="{id}-title">Share “{displayName(board.name)}”</h2>
    {#if made !== undefined}
      <p>
        <strong>Your link is ready.</strong> It works until {timeText(
          made.expiresAt,
          now,
        )} ({timeLeft(made.expiresAt - now)}). Anyone who has it can look at the
        copy you have just shared.
      </p>
      {@render actions(made, "the new link")}
    {:else if madeId !== null}
      <p>The link you just made has ended or was deleted.</p>
    {:else if counts.all === 0}
      <p>This Board has no Cards yet, so there is nothing to share.</p>
    {:else}
      {#if shared === 0}
        <p>Your filter hides every Card, so there is nothing to share.</p>
      {:else}
        <p>
          <strong>You’re sharing what you see now:</strong>
          the Board’s name, {countOf(counts.lists, "List")} and {countOf(
            shared,
            "Card",
          )}, with their titles, pictures, links and colours, and public details
          such as ratings. Titles and pictures you set yourself are included.
          {#if store.search.trim() !== ""}
            Your text search doesn’t count: Cards it hides are included too.
          {/if}
        </p>
      {/if}
      {#if hidden > 0}
        <p class="choice">
          <strong id="{id}-hidden">
            {countOf(hidden, "Card")} hidden by your filter
            {hidden === 1 ? "is" : "are"}
            {choices.hiddenCards ? "included" : "left out"}.
          </strong>
          <label>
            <input
              type="checkbox"
              aria-describedby="{id}-hidden"
              checked={choices.hiddenCards}
              disabled={making}
              onchange={(event) =>
                (choices = {
                  ...choices,
                  hiddenCards: event.currentTarget.checked,
                })}
            />
            Include {hidden === 1 ? "it" : "them"}
          </label>
        </p>
      {/if}
      <p class="choice">
        <label>
          <input
            type="checkbox"
            checked={choices.notes}
            disabled={making}
            onchange={(event) =>
              (choices = { ...choices, notes: event.currentTarget.checked })}
          />
          Include notes
        </label>
        <label>
          <input
            type="checkbox"
            checked={choices.checked}
            disabled={making}
            onchange={(event) =>
              (choices = { ...choices, checked: event.currentTarget.checked })}
          />
          Show which Cards are checked
        </label>
      </p>
      <p>
        <strong>Never included:</strong> your Piles, your own ratings, tags and completion
        times, prices, and your other Boards.
      </p>
      <p>
        <label>
          <strong>Link works for:</strong>
          <select bind:value={lifetime} disabled={making}>
            {#each shareLifetimes as hours (hours)}
              <option value={hours}>{lifetimeLabels[hours]}</option>
            {/each}
          </select>
        </label>
      </p>
      <p>
        <strong>What people can do:</strong> anyone with the link can look, search
        and filter, without signing in. They can’t change your Board or see your later
        changes. They can pass the link on.
      </p>
      <p>
        <strong>What our server sees:</strong> an encrypted copy it can’t read, its
        size, and when it was made and ends. It doesn’t keep who made it. The key
        is only in the link and in this browser, so only this browser can list or
        delete the link. The copy is removed when you delete the link, or at the server’s
        next clean-up after it ends. Our host’s daily snapshots of the server’s disk
        can keep it, still encrypted, for about 5 more days.
      </p>
    {/if}
    {#if !links.kept}
      <p role="alert">
        This browser can’t store your links, so they are listed here only until
        you close or reload this page.
      </p>
    {/if}
    {#if problem !== null}
      <p class="problem" role="alert">
        {problem.message}
        {#if problem.signIn}<a href="/">Sign in again</a>{/if}
      </p>
    {/if}
    {#if others.length > 0}
      <section aria-labelledby="{id}-others">
        <h3 id="{id}-others">
          {madeId === null
            ? "Links to this Board that still work"
            : "Other links to this Board that still work"}
        </h3>
        <ul>
          {#each others as link, index (link.id)}
            <li>
              <span>
                Made {timeText(link.createdAt, now)} · {timeLeft(
                  link.expiresAt - now,
                )}
              </span>
              {@render actions(
                link,
                `link ${index + 1}, made ${timeText(link.createdAt, now)}`,
              )}
            </li>
          {/each}
        </ul>
      </section>
    {/if}
  {/if}
  <div class="dialog-buttons">
    <button
      bind:this={closeButton}
      disabled={making}
      onclick={() => dialog.close()}
    >
      {choosing ? "Cancel" : "Close"}
    </button>
    {#if choosing}
      <button disabled={shared === 0} aria-disabled={making} onclick={make}>
        {making ? "Making the link…" : "Make link"}
      </button>
    {/if}
  </div>
</dialog>

<style>
  .choice {
    display: flex;
    flex-direction: column;
    align-items: flex-start;
    gap: var(--space-2);
  }

  button[aria-disabled="true"] {
    opacity: var(--disabled-opacity);
  }

  .problem {
    padding: var(--space-3);
    border-radius: var(--radius);
    background: var(--color-error-bg);
  }

  .problem a {
    color: inherit;
  }

  section {
    margin: var(--space-4) 0;
    padding-top: var(--space-3);
    border-top: 1px solid var(--color-border);
  }

  ul {
    margin: 0;
    padding: 0;
    list-style: none;
  }

  li {
    padding: var(--space-2) 0;
  }

  .actions {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--space-3);
    margin: var(--space-2) 0;
  }

  .url {
    box-sizing: border-box;
    width: 100%;
  }
</style>
