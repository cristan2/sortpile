import type { State } from "../model/state.ts";
import type { Card, Id, Item } from "../model/types.ts";

/** How one Export format writes its lines (§11.5). */
interface Format {
  readonly board: (name: string) => string;
  readonly list: (title: string) => string;
  /** A Card's title, linked to its Target URL when it has one. */
  readonly card: (title: string, url: string | undefined) => string;
}

const markdown: Format = {
  board: (name) => `# ${name}`,
  list: (title) => `## ${title}`,
  card: (title, url) => {
    if (url === undefined) return title;
    // Brackets in the title and parentheses or spaces in the URL would end the link early.
    const text = title.replace(/[\\[\]]/g, "\\$&");
    const target = url.replace(/ /g, "%20").replace(/\(/g, "%28");
    return `[${text}](${target.replace(/\)/g, "%29")})`;
  },
};

const text: Format = {
  board: (name) => name,
  list: (title) => title,
  card: (title, url) =>
    url === undefined || url === title ? title : `${title} (${url})`,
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
  for (const listId of board.listIds) {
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
  // The override, then the preview's title (a hand-typed one wins, §5.4), then the URL or text.
  const title = oneLine(
    card.titleOverride ||
      item.manualPreview?.title ||
      item.preview?.title ||
      (item.targetUrl ?? item.text),
  );
  const line = `- ${format.card(title, item.targetUrl)}`;
  const note = card.note?.trim();
  if (!note) return line;
  // Further lines of a note are indented, so that they stay part of their Card's list entry.
  return `${line} — ${note.split(/\r\n|\r|\n/).join("\n  ")}`;
}

function oneLine(value: string): string {
  return value.replace(/\s*[\r\n]+\s*/g, " ");
}
