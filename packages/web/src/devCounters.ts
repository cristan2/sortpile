/**
 * Render counters for tests, in development builds only: the Playwright tests check that a drag re-renders
 * no List (SPEC §8.8), and that a change to one Card re-renders no other (§14.1). A production build drops
 * the counting.
 */
declare global {
  interface Window {
    __sortpileRenders?: Record<string, number>;
  }
}

export function countRender(name: string): void {
  if (!import.meta.env.DEV) return;
  const counts = (window.__sortpileRenders ??= {});
  counts[name] = (counts[name] ?? 0) + 1;
}
