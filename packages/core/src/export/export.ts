import { boardListIds } from "../model/columns.ts";
import { itemPreview } from "../model/item.ts";
import type { State } from "../model/state.ts";
import type { Card, Id, Item } from "../model/types.ts";

/** How one Export format writes its lines (§11.5). */
interface Format {
  readonly board: (name: string) => string;
  readonly list: (title: string) => string;
  /** A Card's title, linked to its Target URL when it has one. */
  readonly card: (title: string, url: string | undefined) => string;
  /** A note, whose further lines stay part of their Card's list entry. */
  readonly note: (lines: readonly string[]) => string;
  /** A Card's whole entry, after the list marker, when the Card is Checked (§7.8). */
  readonly checked: (entry: string) => string;
}

/**
 * Keeps the user's text from being read as markdown. An underscore inside a word starts nothing, and is
 * left alone so that a bare URL stays whole.
 */
function escapeInline(value: string): string {
  return value.replace(
    /[\\`*[\]<>~]|(?<![\p{L}\p{N}])_|_(?![\p{L}\p{N}])/gu,
    "\\$&",
  );
}

/** Also what starts a heading, a list or a rule only at the start of a line. */
function escapeLine(value: string): string {
  return escapeInline(value)
    .replace(/^[#+\-=]/, "\\$&")
    .replace(/^(\d+)([.)])/, "$1\\$2");
}

const markdown: Format = {
  board: (name) => `# ${escapeInline(name)}`,
  list: (title) => `## ${escapeInline(title)}`,
  card: (title, url) => {
    if (url === undefined) return escapeLine(title);
    // Spaces, parentheses and angle brackets in the URL would end or change the link.
    const target = url.replace(
      /[ ()<>]/g,
      (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`,
    );
    return `[${escapeInline(title)}](${target})`;
  },
  // Leading spaces go, so that no line becomes a code block.
  note: ([first, ...rest]) =>
    [escapeInline(first!), ...rest.map((l) => escapeLine(l.trimStart()))].join(
      "\n  ",
    ),
  // Each line on its own: a blank one in a note ends the paragraph, and the strikethrough with it.
  checked: (entry) =>
    entry
      .split("\n")
      .map((line) => line.replace(/^(\s*)(.*?\S)\s*$/s, "$1~~$2~~"))
      .join("\n"),
};

const text: Format = {
  board: (name) => name,
  list: (title) => title,
  card: (title, url) =>
    url === undefined || url === title ? title : `${title} (${url})`,
  note: (lines) => lines.join("\n  "),
  checked: (entry) => `✓ ${entry}`,
};

/** A Board as markdown. It cannot be restored (§11.5). */
export function exportMarkdown(state: State, boardId: Id): string {
  return exportBoard(state, boardId, markdown);
}

/** A Board as plain text. It cannot be restored (§11.5). */
export function exportText(state: State, boardId: Id): string {
  return exportBoard(state, boardId, text);
}

function exportBoard(state: State, boardId: Id, format: Format): string {
  const board = state.boards[boardId];
  if (board === undefined) throw new Error(`No Board ${boardId} to export.`);
  const blocks = [format.board(oneLine(board.name))];
  // Columns are layout, not content: the Lists come in reading order (§11).
  for (const listId of boardListIds(board)) {
    const list = state.lists[listId]!;
    blocks.push(format.list(oneLine(list.title)));
    const lines = list.cardIds.map((cardId) => {
      const card = state.cards[cardId]!;
      return cardLine(card, state.items[card.itemId]!, format);
    });
    if (lines.length > 0) blocks.push(lines.join("\n"));
  }
  return blocks.join("\n\n") + "\n";
}

function cardLine(card: Card, item: Item, format: Format): string {
  // Not `cardTitle`: without a preview, an Export names a URL Item by its whole URL (§11.5), not by
  // the host and path a Card shows.
  const title = oneLine(
    card.titleOverride ||
      itemPreview(item).title ||
      (item.targetUrl ?? item.text),
  );
  const linked = format.card(title, item.targetUrl);
  const note = card.note?.trim();
  const entry = note
    ? `${linked} — ${format.note(note.split(/\r\n|\r|\n/))}`
    : linked;
  return `- ${card.checked ? format.checked(entry) : entry}`;
}

function oneLine(value: string): string {
  return value.replace(/\s*[\r\n]+\s*/g, " ");
}
