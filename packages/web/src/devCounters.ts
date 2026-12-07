/**
 * Render counters for tests, in development builds only: B5's Playwright test checks that a drag
 * re-renders no List (SPEC §8.8). A production build drops the counting.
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
