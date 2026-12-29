// The Share links' encrypted copies (SPEC §13.3, ADR 0011), in a file of their own. The share dialog
// promises what the server sees (§13.5.3): an encrypted copy, its size, and when it was made and ends. So
// nothing else is stored, and nothing of it is logged.
import {
  createIdGenerator,
  SHARE_ID_LENGTH,
  type ShareLifetime,
  type Timestamp,
} from "@sortpile/core";
import { createHash, randomBytes } from "node:crypto";
import { mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { DatabaseSync, type StatementSync } from "node:sqlite";
import { loggedError } from "../answers.ts";

/** The copies' file, git-ignored. */
export const DEFAULT_SHARES_PATH = "data/shares.db";
/** Most bytes all the copies may take together *(default, §13.3.6)*. */
export const MAX_SHARES_BYTES = 200 * 1024 * 1024;
/** How often the copies that have ended are deleted while the server runs *(default, §13.3.5)*: 1 hour. */
export const CLEAN_UP_EVERY_MS = 60 * 60 * 1000;
/** How long to wait for another process that has the file open, as the e2e tests' servers do. */
const BUSY_TIMEOUT_MS = 2000;
/**
 * Most copies one statement deletes. SQLite first writes what it deletes to its journal, so all of them
 * at once could need as much room again as the copies take.
 */
const DELETE_BATCH_ROWS = 20;
const MS_PER_HOUR = 60 * 60 * 1000;

export interface ShareStoreOptions {
  /** A file path, or ":memory:" for tests. */
  readonly path?: string;
  /** The clock in milliseconds since 1970, replaceable in tests. */
  readonly now?: () => number;
  readonly maxBytes?: number;
}

export interface NewShare {
  readonly encryptedCopy: Uint8Array;
  readonly lifetimeHours: ShareLifetime;
  /** The SHA-256 of the delete token, in lowercase hex. */
  readonly deleteTokenHash: string;
}

export interface Share {
  readonly encryptedCopy: Uint8Array;
  readonly createdAt: Timestamp;
  readonly expiresAt: Timestamp;
}

/** The SHA-256 of a delete token's text, in lowercase hex. */
const hashOf = (deleteToken: string): string =>
  createHash("sha256").update(deleteToken).digest("hex");

/**
 * A copy that has ended is never answered. It is deleted when the store opens, before a new one is added,
 * and every hour until the store closes.
 */
export class ShareStore {
  readonly #db: DatabaseSync;
  readonly #insert: StatementSync;
  readonly #select: StatementSync;
  readonly #delete: StatementSync;
  readonly #deleteEnded: StatementSync;
  readonly #total: StatementSync;
  readonly #now: () => number;
  readonly #maxBytes: number;
  readonly #newId = createIdGenerator(randomBytes, SHARE_ID_LENGTH);
  readonly #timer: NodeJS.Timeout;

  constructor(options: ShareStoreOptions = {}) {
    const path = options.path ?? DEFAULT_SHARES_PATH;
    this.#now = options.now ?? Date.now;
    this.#maxBytes = options.maxBytes ?? MAX_SHARES_BYTES;
    if (path !== ":memory:") mkdirSync(dirname(path), { recursive: true });
    this.#db = new DatabaseSync(path, { timeout: BUSY_TIMEOUT_MS });
    // SQLite otherwise leaves a deleted row's bytes in the file until something is written over them.
    this.#db.exec(
      `PRAGMA secure_delete = ON;
       CREATE TABLE IF NOT EXISTS shares (
         id TEXT PRIMARY KEY,
         encrypted_copy BLOB NOT NULL,
         delete_token_hash TEXT NOT NULL,
         created_at INTEGER NOT NULL,
         expires_at INTEGER NOT NULL
       );
       CREATE INDEX IF NOT EXISTS shares_expires_at ON shares (expires_at)`,
    );
    this.#insert = this.#db.prepare(
      "INSERT INTO shares (id, encrypted_copy, delete_token_hash, created_at, expires_at) VALUES (?, ?, ?, ?, ?)",
    );
    this.#select = this.#db.prepare(
      "SELECT encrypted_copy, created_at, expires_at FROM shares WHERE id = ? AND expires_at > ?",
    );
    this.#delete = this.#db.prepare(
      "DELETE FROM shares WHERE id = ? AND delete_token_hash = ?",
    );
    this.#deleteEnded = this.#db.prepare(
      "DELETE FROM shares WHERE rowid IN (SELECT rowid FROM shares WHERE expires_at <= ? LIMIT ?)",
    );
    this.#total = this.#db.prepare(
      "SELECT coalesce(sum(length(encrypted_copy)), 0) AS bytes FROM shares",
    );
    this.#tryCleanUp();
    this.#timer = setInterval(() => this.#tryCleanUp(), CLEAN_UP_EVERY_MS);
    // It alone doesn't keep the process running.
    this.#timer.unref();
  }

  /** Keeps a copy, or answers undefined when there is no room for it: no link that still works makes way. */
  add(
    share: NewShare,
  ): { readonly id: string; readonly expiresAt: Timestamp } | undefined {
    this.#cleanUp();
    const { encryptedCopy, lifetimeHours, deleteTokenHash } = share;
    const { bytes } = this.#total.get() as { bytes: number };
    if (bytes + encryptedCopy.length > this.#maxBytes) return undefined;
    const id = this.#newId();
    const createdAt = this.#now();
    const expiresAt = createdAt + lifetimeHours * MS_PER_HOUR;
    this.#insert.run(id, encryptedCopy, deleteTokenHash, createdAt, expiresAt);
    return { id, expiresAt };
  }

  /** The copy under `id`, or undefined when it has ended, was deleted or never was. */
  get(id: string): Share | undefined {
    const row = this.#select.get(id, this.#now()) as
      | { encrypted_copy: Uint8Array; created_at: number; expires_at: number }
      | undefined;
    return (
      row && {
        encryptedCopy: row.encrypted_copy,
        createdAt: row.created_at,
        expiresAt: row.expires_at,
      }
    );
  }

  /**
   * Deletes the copy under `id` if the token is its own. Says whether the link is gone, which it also is
   * when there was none: false only for a wrong token on a link that still works.
   */
  delete(id: string, deleteToken: string): boolean {
    const { changes } = this.#delete.run(id, hashOf(deleteToken));
    return Number(changes) > 0 || this.get(id) === undefined;
  }

  close(): void {
    clearInterval(this.#timer);
    this.#db.close();
  }

  /**
   * Cleans up at the start and every hour, where an error would stop the server. The next hour tries again,
   * and an ended copy isn't answered meanwhile.
   */
  #tryCleanUp(): void {
    try {
      this.#cleanUp();
    } catch (error) {
      console.error(
        `sortpile could not delete the ended Share links: ${loggedError(error)}`,
      );
    }
  }

  #cleanUp(): void {
    const now = this.#now();
    let changes: number | bigint;
    do ({ changes } = this.#deleteEnded.run(now, DELETE_BATCH_ROWS));
    while (Number(changes) === DELETE_BATCH_ROWS);
  }
}
