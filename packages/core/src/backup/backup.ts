import { collections, type State } from "../model/state.ts";
import {
  currentSchema,
  migrate,
  NewerSchemaError,
  type Schema,
  type StoredData,
} from "../storage/schema.ts";
import { BackupError } from "./errors.ts";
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
    throw new BackupError("This file is not a sortpile backup.");
  }
  if (!isObject(file) || file["app"] !== APP)
    throw new BackupError("This file is not a sortpile backup.");
  const { schemaVersion, data } = file;
  const damaged = new BackupError("The backup is damaged.");
  if (!Number.isInteger(schemaVersion) || !isObject(data)) throw damaged;
  // Migrations expect the collections to be there, whatever is in them.
  for (const key of [...collections, "settings"])
    if (!isObject(data[key])) throw damaged;
  let migrated: StoredData;
  try {
    migrated = migrate(data as StoredData, schemaVersion as number, schema);
  } catch (error) {
    if (error instanceof NewerSchemaError) {
      throw new BackupError(
        `This backup was made by a newer version of sortpile (schema version ${error.found}; this one reads up to ${error.supported}). Update sortpile to restore it.`,
      );
    }
    throw damaged;
  }
  return checkState(migrated);
}
