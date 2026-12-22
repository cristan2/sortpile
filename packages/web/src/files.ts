/** The browser's side of Backup and Export: file names and downloads. */

/** `sortpile-backup-YYYY-MM-DD.json`, with the user's local date (§11.4). */
export function backupFileName(date: Date): string {
  const two = (n: number) => String(n).padStart(2, "0");
  const day = `${date.getFullYear()}-${two(date.getMonth() + 1)}-${two(date.getDate())}`;
  return `sortpile-backup-${day}.json`;
}

/** A file named after a Board, without the characters file systems refuse. */
export function boardFileName(name: string, extension: string): string {
  const safe = name
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u001f<>:"/\\|?*]+/g, " ")
    .replace(/\s+/g, " ")
    .replace(/^[. ]+|[. ]+$/g, "");
  return `${safe || "board"}.${extension}`;
}

/** Saves the text of a Backup in the user's downloads, named after today. */
export function downloadBackup(text: string): void {
  download(backupFileName(new Date()), text, "application/json");
}

/** How long a download's object URL is kept, for the browser to take the file. */
const REVOKE_DELAY_MS = 10_000;

/** Saves `text` as a file in the user's downloads. */
export function download(fileName: string, text: string, type: string): void {
  const url = URL.createObjectURL(
    new Blob([text], { type: `${type};charset=utf-8` }),
  );
  const link = document.createElement("a");
  link.href = url;
  link.download = fileName;
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), REVOKE_DELAY_MS);
}
