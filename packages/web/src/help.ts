/**
 * Help's list (SPEC §7.9): every keyboard shortcut of §7.5 and the ways of adding and editing Cards.
 * `HelpDialog` renders it. A new shortcut or gesture gets its row here.
 */
import { commandKeyName, isMac } from "./keyboard.ts";

export type HelpRow = {
  /** The keys, or the gesture. */
  keys: string;
  does: string;
};

export type HelpGroup = { title: string; rows: HelpRow[] };

/** The groups Help shows on this `platform` (the browser's), naming ⌘ for Ctrl on a Mac. */
export function helpGroups(platform: string): HelpGroup[] {
  const ctrl = commandKeyName(platform);
  // A Mac's key labelled Delete is Backspace to the browser: the Delete a Card answers to takes fn.
  const del = isMac(platform) ? "fn+Delete" : "Delete";
  return [
    {
      title: "Adding",
      rows: [
        { keys: "Enter", does: "In an add box, add one Item per line" },
        { keys: "Shift+Enter", does: "In an add box, start a new line" },
        {
          keys: `${ctrl}+Enter`,
          does: "In a List's add box, add, then open the editor if that made exactly one Card",
        },
        {
          keys: "Paste several lines",
          does: "In an add box, add them at once, one Item per line",
        },
        {
          keys: "↓ / ↑",
          does: "In a List's add box, select one of the Items found in your Piles; Enter or a click puts it on the List",
        },
        {
          keys: "Add 5 to list…",
          does: "In the open Pile, or in the results of the search of all Piles, add every unplaced Item that shows to a List of the Board, or to a new one",
        },
      ],
    },
    {
      title: "Cards",
      rows: [
        { keys: "Double-click", does: "Open the Card editor" },
        {
          keys: "Double-click a colour",
          does: "In the Card editor, or a List's or a Pile's Colour… dialog, save and close",
        },
        {
          keys: "Enter",
          does: "On a focused Card (click it, or reach it with Tab), open the Card editor",
        },
        {
          keys: "Click the #N badge",
          does: "Check or uncheck the Card: the badge turns into a box under the pointer",
        },
        { keys: "Space", does: "Check or uncheck the focused Card" },
        {
          keys: "Point at a Pile mark",
          does: "See every Pile that holds the Card's Item or a Duplicate of it. The Card editor names them too",
        },
        {
          keys: "Click <",
          does: "Move to Pile: the < shows on the Card under the pointer",
        },
        {
          keys: `${ctrl}+click <`,
          does: "Delete the Item from every Board and Pile: the < turns into ✕",
        },
        { keys: del, does: "Move the focused Card back to its Pile" },
        {
          keys: `${ctrl}+${del}`,
          does: "Delete the focused Card's Item from every Board and Pile",
        },
      ],
    },
    {
      title: "Moving with the keyboard, from a focused Card or Pile row",
      rows: [
        {
          keys: "↑ / ↓ or W / S",
          does: "Go to the Card or row above or below",
        },
        {
          keys: "← / → or A / D",
          does: "Move the Card to the end of a List in the Column on that side; → or D puts a Pile's Item on a List of the first Column",
        },
        {
          keys: "↑ / ↓ and Enter, or 1 to 9",
          does: "Choose the List, when that Column has several; Esc cancels",
        },
        {
          keys: "Shift+↑ / Shift+↓ or Shift+W / Shift+S",
          does: "Move the Card up or down within its List",
        },
        {
          keys: "P",
          does: "On an Item in My pile or in a Pile you made, move it to another such Pile; its Cards stay. Dragging it onto that Pile's name does the same",
        },
        {
          keys: "Shift+← / Shift+→ or Shift+A / Shift+D",
          does: "Go to the Column on that side, or from the first one to the open Pile and back, without moving the Card",
        },
      ],
    },
    {
      title: "On a touch screen",
      rows: [
        {
          keys: "Rest a finger, then drag",
          does: "On a Card, a Pile's Item, a List's header or a Pile's name, pick it up and drop it where you let go",
        },
        {
          keys: "Rest a finger, then flick left or right",
          does: "Send the Card to the end of a List in the Column on that side; a flick to the right puts a Pile's Item on a List of the first Column in view",
        },
      ],
    },
    {
      title: "Boards, Lists and Piles",
      rows: [
        {
          keys: "🔓",
          does: "Beside a Board in the list that the Board's name opens, lock the Board, so that nothing on it changes by accident; click it again to unlock",
        },
        {
          keys: "Alt+↑ / Alt+↓",
          does: "In the list that the Board's name opens, on a Board's name, move the Board up or down",
        },
        {
          keys: "Alt+↑ / Alt+↓",
          does: "On a Pile's name in the Piles panel, move the Pile up or down",
        },
        {
          keys: "Share board…",
          does: "Under the list that the Board's name opens, make a link that shows anyone who has it a read-only copy of the open Board, for as long as you choose, a week at most. The same dialog lists the links made in this browser, and deletes them",
        },
        {
          keys: "Delete list…",
          does: "In a List's menu, delete the List. It asks whether its Cards go back to their Piles, or their Items are deleted from every Board and Pile",
        },
        {
          keys: "+ Add pile…",
          does: "In the Piles panel, make a Pile. Choose the Source that fills it, such as a Steam wishlist or a file, and the dialog says what it brings and how it refreshes. Or leave the Source at None for a Pile of your own, such as Articles, and add links and text to it by hand. Such a Pile can have a Type, for the links and text that don't say what they are. The menu of a Pile of your own renames it, changes its settings and deletes it, and deleting asks whether its Items move to My pile",
        },
        {
          keys: "Board settings",
          does: "The cog beside a Board in the list that the Board's name opens. Open its settings: its name, a colour for the top bar, its Default Pile, and the Piles it shows",
        },
        {
          keys: "Make default, Use for this board",
          does: "In a Pile's menu, choose which Pile takes what you add to a List: on every Board, or only on the one that is open. It is My pile until you choose, and a Board with no choice of its own follows the one for every Board",
        },
        {
          keys: "Piles on this board…",
          does: "In the Piles panel, choose the Piles that show while this Board is open. Each Board has its own choice, which is in its settings too",
        },
        {
          keys: "Click a Pile's name",
          does: "Open or close the Pile; in the results of the search of all Piles, collapse or expand what was found there",
        },
        {
          keys: "Filter",
          does: "Beside the open Pile's search, the search of all Piles or the Board's search, filter the Items or Cards there by facts such as Has demo: Include shows only those known to have it, Exclude hides those",
        },
        {
          keys: "← / →",
          does: "In the Filter dropdown, choose Off, Include or Exclude; Tab goes to the next filter",
        },
        {
          keys: "Click a filter's chip",
          does: "Turn that filter off; Clear filters turns them all off",
        },
        {
          keys: "Alt+← / Alt+→",
          does: "In a List's header, reached with Tab, move the List left or right; a List stacked with others moves out into a Column of its own on that side",
        },
        {
          keys: "Alt+↑ / Alt+↓",
          does: "In a List's header, reached with Tab, move the List up or down within its Column",
        },
      ],
    },
    {
      title: "Everywhere",
      rows: [
        {
          keys: `${ctrl}+Z`,
          does: "Undo, outside a text field or dialog; the ↶ button beside Menu does the same",
        },
        {
          keys: `${ctrl}+Y or ${ctrl}+Shift+Z`,
          does: "Redo, outside a text field or dialog; the ↷ button beside Menu does the same",
        },
        { keys: "/", does: "Search the Board, outside a text field or dialog" },
        { keys: "?", does: "Open Help, outside a text field or dialog" },
        {
          keys: "Esc",
          does: "Cancel editing or a drag, or close a dialog, a menu or an add box's suggestions",
        },
      ],
    },
  ];
}
