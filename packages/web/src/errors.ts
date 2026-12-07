/** The reason of an error, to follow a message for the user: " (reason)", or nothing. */
export function reasonOf(error: unknown): string {
  return error instanceof Error ? ` (${error.message})` : "";
}
