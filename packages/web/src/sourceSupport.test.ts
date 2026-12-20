import { describe, expect, it } from "vitest";
import { SOURCE_ACTIONS, SOURCE_SUPPORT } from "./sourceSupport.ts";

const sources = SOURCE_SUPPORT.flatMap((category) => category.sources);

describe("SOURCE_SUPPORT", () => {
  it("says how, wherever an action isn't wholly supported", () => {
    const unexplained = sources.flatMap((source) =>
      source.actions
        .filter((entry) => entry.support !== "yes" && !entry.note?.trim())
        .map((entry) => `${source.name}: ${entry.action}`),
    );
    expect(unexplained).toEqual([]);
  });

  it("lists each Source once, with its actions once each and in the list's order", () => {
    const names = sources.map((source) => source.name);
    expect(new Set(names).size).toBe(names.length);
    for (const source of sources) {
      const order = source.actions.map((entry) =>
        SOURCE_ACTIONS.indexOf(entry.action),
      );
      expect(order, source.name).toEqual(
        [...new Set(order)].sort((a, b) => a - b),
      );
    }
  });
});
