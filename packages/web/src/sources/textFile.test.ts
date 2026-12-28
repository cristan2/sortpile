import { emptyState } from "@sortpile/core";
import { describe, expect, it } from "vitest";
import type { SingleSourceFile } from "./adapter.ts";
import { NO_LINES, NOT_A_TEXT_FILE, textFileAdapter } from "./textFile.ts";

const LIST =
  "Amélie\r\n\r\n  https://example.com/a \r\n\t\r\n東京物語\r\nhttp://example.com/b";
const ROWS = [
  { text: "Amélie" },
  { targetUrl: "https://example.com/a" },
  { text: "東京物語" },
  { targetUrl: "http://example.com/b" },
];

/** `text` in UTF-16, without a byte order mark. */
function utf16(text: string, littleEndian: boolean): Uint8Array<ArrayBuffer> {
  const bytes = new Uint8Array(text.length * 2);
  const view = new DataView(bytes.buffer);
  for (let i = 0; i < text.length; i++)
    view.setUint16(i * 2, text.charCodeAt(i), littleEndian);
  return bytes;
}

async function read(
  content: BlobPart,
  name = "list.txt",
): Promise<SingleSourceFile> {
  const file = await textFileAdapter.file!.read(new File([content], name));
  if (file.holds !== "one") throw new Error("A text file is one Source.");
  return file;
}

describe("textFileAdapter", () => {
  it("reads one row per non-empty line, in line order", async () => {
    expect((await read(LIST)).rows).toEqual(ROWS);
  });

  it.each([
    ["UTF-8 with a byte order mark", "\ufeff" + LIST],
    ["UTF-16LE, as Windows PowerShell writes it", utf16("\ufeff" + LIST, true)],
    ["UTF-16BE", utf16("\ufeff" + LIST, false)],
    ["UTF-8 padded with NULs", LIST + "\0".repeat(100)],
    ["UTF-16LE padded with NULs", utf16("\ufeff" + LIST + "\0\0", true)],
  ])("reads the same rows from %s", async (_, content) => {
    expect((await read(content)).rows).toEqual(ROWS);
  });

  it.each([
    ["an empty file", ""],
    ["blank lines", " \r\n\t\n"],
    ["a byte order mark alone", "\ufeff"],
  ])("refuses %s", async (_, content) => {
    await expect(read(content)).rejects.toThrow(NO_LINES);
  });

  it.each([
    ["a ZIP", new Uint8Array([0x50, 0x4b, 3, 4, 0x14, 0, 0, 0])],
    ["bytes that aren't UTF-8", new Uint8Array([0x41, 0x6d, 0xe9, 0x6c])],
    ["UTF-16 cut in half", utf16("\ufeffab", true).slice(0, -1)],
    ["UTF-16 without a byte order mark", utf16("Hades", true)],
    ["text with a NUL within it", "Hades\0Celeste"],
  ])("refuses %s", async (_, content) => {
    await expect(read(content)).rejects.toThrow(NOT_A_TEXT_FILE);
  });

  it("suggests the file's name without its extension, and keeps the whole name", async () => {
    const file = await read("a", "To read. 2026.txt");
    expect(file.name(emptyState())).toBe("To read. 2026");
    expect(file.config).toEqual({ file: "To read. 2026.txt" });
    expect((await read("a", "wishlist")).name(emptyState())).toBe("wishlist");
    expect((await read("a", ".txt")).name(emptyState())).toBe("Text file");
  });
});
