<script lang="ts" module>
  import type { Id } from "@sortpile/core";

  /** What the popup asks, and what it offers. */
  export interface Question {
    /** What shows over the choices. */
    readonly heading: string;
    /** The popup's accessible name. */
    readonly label: string;
    readonly choices: readonly { readonly id: Id; readonly name: string }[];
    /** The Item that changes Piles: the choices hold while it stays in its Own pile. */
    readonly itemId?: Id;
    /**
     * What the choices were worked out from, when not the Boards, Lists, Cards and Piles: the popup is
     * cancelled when one of these changes.
     */
    readonly from?: () => readonly unknown[];
  }

  /** What was picked: a choice's id, or the title typed for a new List. */
  export type Answer = Id | { readonly newListTitle: string };
</script>

<script lang="ts">
  import { MAX_NAME_LENGTH } from "@sortpile/core";
  import { tick } from "svelte";
  import { dropdownStyle, onBoxMoved } from "../dropdownPlace.ts";
  import { keyDirection } from "../keyboard.ts";
  import { displayName } from "../names.ts";
  import { refocusRow } from "../shownRows.ts";
  import { getStore } from "../state/store.svelte.ts";

  /**
   * The popup that asks where a Card or an Item goes (§7.5), to which List of a Column or which Own pile, beside
   * its Card or row, which stays highlighted. ↑/↓ or W/S and Enter pick one, 1 to 9 pick one by its place, and
   * so does a click. Esc, Tab, a click outside or a change to the Boards, the Piles or the Item's own Pile, such
   * as an undo, cancels. It is in a popover as large as the window, over everything, which dims the page and takes the click outside, so that it only cancels.
   *
   * It also asks which List the Items a Pile shows go to (§7.2), then ending with "New list…", which turns into
   * a field for the List's title: Enter submits it, unless it is empty.
   */

  /** The popup's width in px (default). */
  const WIDTH_PX = 240;
  /** How many choices have a digit that picks them. */
  const DIGITS = 9;

  const store = getStore();
  let asking: {
    readonly anchor: HTMLElement;
    readonly question: Question;
    readonly answer: (picked: Answer | undefined) => void;
    /** Whether the popup ends with "New list…". */
    readonly newList: boolean;
    /** Whether the anchor, given the focus back, is scrolled into view. */
    readonly scrolls: boolean;
    /** What the choices were worked out from. */
    readonly from: readonly unknown[];
  } | null = $state.raw(null);
  let popup: HTMLElement | undefined = $state();
  let style = $state("");
  /** Whether the title of a new List is being typed, and its text. */
  let naming = $state(false);
  let title = $state("");
  /** Whether the press under way began on the dimmed page, not in the popup. */
  let pressedShade = false;
  /** Whether Enter went down in the popup and is still held. */
  let enterHeld = false;

  /** All that says what the choices are. Of the Items, whose previews arrive at any time, only the asked one's Pile. */
  const fromOf = ({ itemId, from }: Question): readonly unknown[] =>
    from?.() ?? [
      store.state.settings.activeBoardId,
      store.state.boards,
      store.state.lists,
      store.state.cards,
      store.state.piles,
      itemId && store.state.items[itemId]?.ownPileId,
    ];

  /**
   * Asks beside `anchor` which of the choices; undefined when the user cancels. The anchor has the focus after,
   * and is scrolled into view unless `scrolls` is false: a flick leaves the Board where it is (§8.11).
   */
  export async function ask(
    anchor: HTMLElement,
    question: Question,
    scrolls: boolean,
  ): Promise<Id | undefined> {
    // With no "New list…", only a choice's id is picked.
    return (await open(anchor, question, scrolls, false)) as Id | undefined;
  }

  /** As `ask`, with "New list…" after the choices. */
  export function askOrName(
    anchor: HTMLElement,
    question: Question,
  ): Promise<Answer | undefined> {
    return open(anchor, question, true, true);
  }

  function open(
    anchor: HTMLElement,
    question: Question,
    scrolls: boolean,
    newList: boolean,
  ): Promise<Answer | undefined> {
    cancel();
    naming = false;
    title = "";
    anchor.toggleAttribute("data-choosing", true);
    return new Promise((answer) => {
      const from = fromOf(question);
      asking = { anchor, question, answer, newList, scrolls, from };
      place();
    });
  }

  /** Closes the popup and gives its anchor the focus back, for `ask`'s caller to move on. */
  async function close(picked: Answer | undefined): Promise<void> {
    if (asking === null) return;
    const { anchor, answer } = asking;
    // First, as removing the popup takes the focus from it, which would cancel.
    asking = null;
    anchor.removeAttribute("data-choosing");
    await tick();
    anchor.focus({ preventScroll: true });
    answer(picked);
  }

  /** Cancels when the choices may have changed or the focus left: the anchor takes it, unless something else has. */
  function cancel(): void {
    if (asking === null) return;
    const { anchor, answer, scrolls } = asking;
    asking = null;
    anchor.removeAttribute("data-choosing");
    answer(undefined);
    // Once the change shows, or the focus is where it was going.
    setTimeout(() => {
      if (document.activeElement === document.body) refocusRow(anchor, scrolls);
    });
  }

  function place(): void {
    if (asking !== null) style = dropdownStyle(asking.anchor, WIDTH_PX);
  }

  $effect(() => (asking === null ? undefined : onBoxMoved(place)));

  // An undo, or another tab, may have moved the Card, the Lists or the Piles, so the question no longer holds.
  $effect(() => {
    if (asking === null) return;
    const now = fromOf(asking.question);
    if (asking.from.some((part, index) => part !== now[index])) cancel();
  });

  function show(node: HTMLElement): void {
    node.showPopover();
    node.querySelector("button")?.focus();
  }

  const focus = (input: HTMLInputElement) => input.focus();

  /**
   * Enter still held down after it picked one does nothing more: the focus is by then on a Card, which it
   * would edit, or on a title, which it would press.
   */
  function ignoreHeldEnter(event: KeyboardEvent): void {
    if (!event.repeat) enterHeld = false;
    else if (enterHeld && event.key === "Enter") {
      event.preventDefault();
      event.stopPropagation();
    }
  }

  /** Keys in the title's field are typed: only Enter, Esc and Tab act. */
  function onfieldkeydown(event: KeyboardEvent): void {
    if (
      event.key !== "Enter" &&
      event.key !== "Escape" &&
      event.key !== "Tab"
    ) {
      event.stopPropagation();
      return;
    }
    if (event.key === "Enter") enterHeld = true;
    event.preventDefault();
    event.stopPropagation();
    if (event.key !== "Enter") void close(undefined);
    else if (!event.isComposing && title.trim() !== "")
      void close({ newListTitle: title.trim() });
  }

  function onkeydown(event: KeyboardEvent): void {
    if (event.key === "Enter") enterHeld = true;
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    const buttons = [...(popup?.querySelectorAll("button") ?? [])];
    const direction = keyDirection(event.key);
    if (event.key === "Escape" || event.key === "Tab") {
      // Esc closes only the popup, not a question or a found Card too.
      event.stopPropagation();
      void close(undefined);
    } else if (direction === "up" || direction === "down") {
      const at = buttons.findIndex((b) => b === document.activeElement);
      const step = direction === "up" ? -1 : 1;
      buttons[(at + step + buttons.length) % buttons.length]?.focus();
    } else if (/^[1-9]$/.test(event.key)) {
      buttons[Number(event.key) - 1]?.click();
    } else if (direction === undefined) return;
    event.preventDefault();
  }

  /** The focus left, by code. Not when the whole window lost it. */
  function onfocusout(event: FocusEvent): void {
    if (popup?.contains(event.relatedTarget as Node | null)) return;
    if (document.hasFocus()) cancel();
  }
</script>

<svelte:window onkeydowncapture={ignoreHeldEnter} />

{#if asking !== null}
  <!-- A press on it, or on the popup's edge or scrollbar, leaves the focus where it is. It cancels by the click,
       not the press: with it gone by then, a finger's click would go to what was under it. The keys have Esc. -->
  <div
    class="shade"
    popover="manual"
    role="presentation"
    onmousedown={(event) => {
      // Except in the title's field, where a press places the caret.
      if (!(event.target instanceof HTMLInputElement)) event.preventDefault();
    }}
    onpointerdown={(event) =>
      (pressedShade = event.target === event.currentTarget)}
    onclick={(event) => {
      // A selection dragged out of the title's field ends in a click here too, which cancels nothing.
      if (pressedShade && event.target === event.currentTarget)
        void close(undefined);
    }}
    {@attach show}
  >
    <div
      class="chooser"
      role="menu"
      tabindex="-1"
      aria-label={asking.question.label}
      {style}
      bind:this={popup}
      {onkeydown}
      {onfocusout}
    >
      <!-- For the eye only: the popup's name says it already. -->
      <div class="heading" aria-hidden="true">{asking.question.heading}</div>
      {#each asking.question.choices as { id, name }, index (id)}
        <button
          class="plain"
          role="menuitem"
          tabindex="-1"
          onclick={() => close(id)}
        >
          <span class="digit" aria-hidden="true">
            {index < DIGITS ? index + 1 : ""}
          </span>
          <span class="title">{displayName(name)}</span>
        </button>
      {/each}
      {#if asking.newList}
        {#if naming}
          <input
            {@attach focus}
            bind:value={title}
            aria-label="New list title"
            placeholder="List title"
            maxlength={MAX_NAME_LENGTH}
            onkeydown={onfieldkeydown}
          />
        {/if}
        <!-- Hidden, not removed, once the field is there: removing the focused button would cancel. -->
        <button
          class="plain"
          class:hidden={naming}
          role="menuitem"
          tabindex="-1"
          onclick={() => (naming = true)}
        >
          <span class="digit" aria-hidden="true">
            {asking.question.choices.length < DIGITS
              ? asking.question.choices.length + 1
              : ""}
          </span>
          <span class="title">New list…</span>
        </button>
      {/if}
    </div>
  </div>
{/if}

<style>
  /* Over the whole window, dimming it as a dialog does, as the Cards behind have the popup's surface and
     border (§7.5). In place of the browser's own look and centring of a popover. */
  .shade {
    inset: 0;
    width: auto;
    height: auto;
    max-width: none;
    max-height: none;
    margin: 0;
    padding: 0;
    border: none;
    background: var(--color-backdrop);
  }

  /* Placed by `place`. */
  .chooser {
    position: fixed;
    box-sizing: border-box;
    padding: var(--space-2);
    overflow-y: auto;
    overscroll-behavior: contain;
    border: 1px solid var(--color-border);
    border-radius: var(--radius);
    background: var(--color-surface);
    color: var(--color-text);
  }

  .heading {
    padding: var(--space-1) var(--space-3) var(--space-2);
    color: var(--color-text-muted);
    font-weight: var(--font-weight-bold);
  }

  button {
    display: flex;
    align-items: center;
    gap: var(--space-3);
    width: 100%;
    text-align: start;
  }

  /* Shown after a click or a tap opened the popup too, as Enter acts on it. */
  button:focus {
    outline: 2px solid var(--color-focus);
    outline-offset: -2px;
    background: var(--color-surface-hover);
  }

  button.hidden {
    display: none;
  }

  input {
    box-sizing: border-box;
    width: 100%;
    min-width: 0;
  }

  .digit {
    flex: none;
    min-width: 1ch;
    color: var(--color-text-muted);
  }

  .title {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  /* Tall enough for a finger. */
  :global([data-phone]) :is(button, input) {
    min-height: var(--phone-row-min-height);
  }
</style>
