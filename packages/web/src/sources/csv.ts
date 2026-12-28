// CSV as Letterboxd (docs/measurements/F1.md §2), Goodreads (K1.md §7) and IMDb (docs/build-log/M5.md) export
// it: comma-separated, CRLF or LF line ends, and a field quoted when it holds a comma, a doubled quote or a line
// break.

/**
 * Parses CSV text into records of fields. A quoted field keeps its commas and line breaks, and a doubled
 * quote in it is one quote. A blank line is a record with one empty field, so a caller can find the
 * blank line of a list file's header block. A final line end adds no record.
 */
export function parseCsv(text: string): string[][] {
  const records: string[][] = [];
  let record: string[] = [];
  let field = "";
  let quoted = false;
  let i = 0;
  while (i < text.length) {
    const char = text[i]!;
    if (quoted) {
      if (char === '"') {
        if (text[i + 1] === '"') {
          field += '"';
          i += 2;
          continue;
        }
        quoted = false;
      } else field += char;
      i++;
      continue;
    }
    if (char === '"') quoted = true;
    else if (char === ",") {
      record.push(field);
      field = "";
    } else if (char === "\r" || char === "\n") {
      record.push(field);
      records.push(record);
      record = [];
      field = "";
      if (char === "\r" && text[i + 1] === "\n") i++;
    } else field += char;
    i++;
  }
  if (field !== "" || record.length > 0) {
    record.push(field);
    records.push(record);
  }
  return records;
}

/**
 * Whether the last of a file's records has fewer fields than its header, as in a partial download. A cut between
 * two rows can't be told.
 */
export function isCutShort(
  header: readonly string[],
  records: readonly (readonly string[])[],
): boolean {
  const last = records.findLast((record) => !isBlank(record));
  return last !== undefined && last.length < header.length;
}

/** Whether a file stops within a quoted field: every other quote is one of a pair. */
export function hasOpenQuote(text: string): boolean {
  let open = false;
  for (const char of text) if (char === '"') open = !open;
  return open;
}

/** Whether a record is a blank line. */
export function isBlank(record: readonly string[]): boolean {
  return record.length === 1 && record[0] === "";
}

/**
 * Records under a header record as objects keyed by its column names, blank lines skipped. A missing
 * field reads as empty.
 */
export function withHeader(
  header: readonly string[],
  records: readonly (readonly string[])[],
): Record<string, string>[] {
  return records
    .filter((record) => !isBlank(record))
    .map((record) =>
      Object.fromEntries(
        header.map((column, index) => [column, record[index] ?? ""]),
      ),
    );
}

/** A CSV file whose first record is its header, as objects. */
export function parseTable(text: string): Record<string, string>[] {
  const [header, ...records] = parseCsv(text);
  return header === undefined ? [] : withHeader(header, records);
}
