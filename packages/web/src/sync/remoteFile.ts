/** The synced copy's text, and the revision that has it. */
export interface RemoteText {
  readonly text: string;
  readonly revision: string;
}

/**
 * The file that holds the synced copy (§17.1.2), wherever it is kept. A revision names one content of
 * the file: it differs after every upload.
 *
 * Every method rejects when it can't get an answer, and must do so in the end rather than wait forever:
 * no other tab can sync meanwhile. An upload that rejects may still have been stored.
 */
export interface RemoteFile {
  /** The file's revision now, or `null` when there is no file. */
  revision(): Promise<string | null>;
  /** The file, or `null` when there is none. */
  download(): Promise<RemoteText | null>;
  /**
   * Replaces the file and returns its new revision, on condition that its revision is still `expected`,
   * or with `null` that there is no file. Otherwise it stores nothing and returns `"changed"`.
   */
  upload(
    text: string,
    expected: string | null,
  ): Promise<{ readonly revision: string } | "changed">;
}
