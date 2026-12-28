/** Why an operation is impossible. */
export type OperationErrorCode =
  /** An id names no record of the kind expected. */
  | "unknown-id"
  /** A Board name or List title is longer than `MAX_NAME_LENGTH` (§3.5). */
  | "name-too-long"
  /** A Card may only move between Lists of its own Board (§3.3). */
  | "other-board"
  /** It would change a locked Board (§3.6). */
  | "locked"
  /** The operation's fields contradict each other. */
  | "invalid";

/** Thrown by `apply` for an operation that cannot be applied. The state is then unchanged. */
export class OperationError extends Error {
  readonly code: OperationErrorCode;

  constructor(code: OperationErrorCode, message: string) {
    super(message);
    this.name = "OperationError";
    this.code = code;
  }
}
