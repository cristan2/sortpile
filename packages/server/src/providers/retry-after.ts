// `Retry-After` (SPEC §12.4): how long a service that refused a request asks to be left alone.
const MS_PER_SECOND = 1000;

/** How long a `Retry-After` header asks to wait, in seconds or until an HTTP date; `otherwise` when it says neither. */
export function retryAfterMs(
  header: string | null,
  now: number,
  otherwise: number,
): number {
  if (header !== null) {
    const trimmed = header.trim();
    if (/^\d+$/.test(trimmed)) return Number(trimmed) * MS_PER_SECOND;
    const date = Date.parse(trimmed);
    if (!Number.isNaN(date)) return Math.max(0, date - now);
  }
  return otherwise;
}
