import type { State } from "../model/state.ts";
import {
  currentSchema,
  migrate,
  type Schema,
  type StoredData,
} from "../storage/schema.ts";
import { damaged, NewerBackupError, notABackup } from "./errors.ts";
import { checkState, isObject } from "./validate.ts";

/** Marks a JSON file as one of ours, so another file is refused with a clear message. */
const APP = "sortpile";

/** All data as the text of a Backup file (§11.4). */
export function toBackup(state: State, schema: Schema = currentSchema): string {
  return JSON.stringify(
    { app: APP, schemaVersion: schema.version, data: state },
    null,
    2,
  );
}

/**
 * The State in a Backup file, migrated when the Backup is older than the schema. Throws a `BackupError`
 * when the file is not a Backup, is damaged, or was made by a newer version of sortpile.
 */
export function fromBackup(
  text: string,
  schema: Schema = currentSchema,
): State {
  let file: unknown;
  try {
    file = JSON.parse(text);
  } catch {
    throw notABackup();
  }
  if (!isObject(file) || file["app"] !== APP) throw notABackup();
  const { schemaVersion, data } = file;
  if (typeof schemaVersion !== "number" || !Number.isInteger(schemaVersion))
    throw damaged();
  // Before the data is looked at: a newer shape is unknown here.
  if (schemaVersion > schema.version) {
    throw new NewerBackupError(
      `This backup was made by a newer version of sortpile (schema version ${schemaVersion}; this one reads up to ${schema.version}). Update sortpile to restore it.`,
    );
  }
  if (!isObject(data)) throw damaged();
  let migrated: StoredData;
  try {
    // An older shape is unknown here too: only the migrated data is checked.
    migrated = migrate(data as StoredData, schemaVersion, schema);
  } catch {
    throw damaged();
  }
  return checkState(migrated);
}
