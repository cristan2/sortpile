import { describe, expect, it, vi } from "vitest";
import {
  clampInspectorWidth,
  INSPECTOR_WIDTH_DEFAULT,
  INSPECTOR_WIDTH_MAX,
  INSPECTOR_WIDTH_MIN,
  loadInspectorWidth,
} from "./width.ts";

describe("the Inspector's width", () => {
  it("stays within its limits, in whole pixels", () => {
    expect(clampInspectorWidth(100)).toBe(INSPECTOR_WIDTH_MIN);
    expect(clampInspectorWidth(10_000)).toBe(INSPECTOR_WIDTH_MAX);
    expect(clampInspectorWidth(401.6)).toBe(402);
    expect(clampInspectorWidth(Number.NaN)).toBe(INSPECTOR_WIDTH_DEFAULT);
  });

  it("is read back from its own key, and is the default without one", () => {
    let stored: string | null = null;
    vi.stubGlobal("localStorage", { getItem: () => stored });
    expect(loadInspectorWidth()).toBe(INSPECTOR_WIDTH_DEFAULT);
    stored = "9000";
    expect(loadInspectorWidth()).toBe(INSPECTOR_WIDTH_MAX);
    vi.unstubAllGlobals();
  });
});
