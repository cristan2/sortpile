// A film's runtime (SPEC §5.1): what counts as one, and how it is written.

const MINUTES_PER_HOUR = 60;

/** Whether a value is a preview's runtime: a whole number of minutes, or 0 when TMDB has none. */
export function isRuntime(value: unknown): value is number {
  return Number.isSafeInteger(value) && (value as number) >= 0;
}

/** A runtime as it shows (§7.3): `45 min` under an hour, `2 h` for whole hours, otherwise `2 h 16 min`. */
export function formatRuntime(runtime: number): string {
  const hours = Math.floor(runtime / MINUTES_PER_HOUR);
  const minutes = runtime % MINUTES_PER_HOUR;
  if (hours === 0) return `${minutes} min`;
  return minutes === 0 ? `${hours} h` : `${hours} h ${minutes} min`;
}
