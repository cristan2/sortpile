// The text of an uploaded file, whatever Unicode encoding its program chose.

/** The byte order marks a text file may start with. Without one, a file is read as UTF-8. */
const BYTE_ORDER_MARKS = [
  { bytes: [0xff, 0xfe], encoding: "utf-16le" },
  { bytes: [0xfe, 0xff], encoding: "utf-16be" },
] as const;

/** The control characters no text file holds: all but tab, the line ends, vertical tab and form feed. */
// eslint-disable-next-line no-control-regex
const NOT_TEXT = /[\u0000-\u0008\u000e-\u001f]/;

/** `text` without the NULs at its end. A loop, as `/\0+$/` is slow on a binary file's long runs of them. */
function withoutPadding(text: string): string {
  let end = text.length;
  while (end > 0 && text[end - 1] === "\0") end--;
  return text.slice(0, end);
}

/**
 * Decodes a file to text: UTF-8, with or without a byte order mark, or UTF-16 when its byte order mark
 * says so, as Windows PowerShell 5.1 writes a redirected output. The mark is left out, and so
 * are NULs at the end, which some downloads and copies pad a file with. Returns undefined for bytes that
 * aren't text in these encodings, rather than text with broken characters.
 */
export function decodeText(bytes: Uint8Array): string | undefined {
  const encoding =
    BYTE_ORDER_MARKS.find((mark) =>
      mark.bytes.every((byte, index) => bytes[index] === byte),
    )?.encoding ?? "utf-8";
  try {
    const text = withoutPadding(
      new TextDecoder(encoding, { fatal: true }).decode(bytes),
    );
    return NOT_TEXT.test(text) ? undefined : text;
  } catch {
    return undefined;
  }
}
