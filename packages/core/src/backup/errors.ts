/** A file that can't be restored. The message is for the user. */
export class BackupError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "BackupError";
  }
}

/** The file was made by a newer version of sortpile: it isn't damaged, but this version can't read it. */
export class NewerBackupError extends BackupError {}

export const notABackup = () =>
  new BackupError("This file is not a sortpile backup.");

/** `path` names the part of the file that is wrong, when one part is. */
export const damaged = (path?: string) =>
  new BackupError(
    path === undefined
      ? "The backup is damaged."
      : `The backup is damaged: ${path} is not valid.`,
  );
