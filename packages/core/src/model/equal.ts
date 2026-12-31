const NO_FIELDS: ReadonlySet<string> = new Set();

/**
 * Deep equality of JSON-like values. The order of an object's keys doesn't matter, and a field that is
 * `undefined` equals a missing one, since a file keeps neither. Fields in `ignored` aren't compared, at the top
 * level only.
 */
export function equalData(
  a: unknown,
  b: unknown,
  ignored: ReadonlySet<string> = NO_FIELDS,
): boolean {
  if (Object.is(a, b)) return true;
  if (
    typeof a !== "object" ||
    typeof b !== "object" ||
    a === null ||
    b === null ||
    Array.isArray(a) !== Array.isArray(b)
  )
    return false;
  if (Array.isArray(a) && a.length !== (b as unknown[]).length) return false;
  const left = a as Record<string, unknown>;
  const right = b as Record<string, unknown>;
  return [...new Set([...Object.keys(left), ...Object.keys(right)])].every(
    (key) =>
      ignored.has(key) ||
      equalData(
        Object.hasOwn(left, key) ? left[key] : undefined,
        Object.hasOwn(right, key) ? right[key] : undefined,
      ),
  );
}
