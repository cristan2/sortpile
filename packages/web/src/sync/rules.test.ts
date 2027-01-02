import {
  apply,
  emptyState,
  sequentialIds,
  type Item,
  type Settings,
  type State,
} from "@sortpile/core";
import { describe, expect, it } from "vitest";
import { sameData } from "./compare.ts";
import { decide } from "./decide.ts";
import { withDeviceSettings } from "./deviceSettings.ts";

describe("decide (§17.2.1)", () => {
  const sync = { revision: "r1", copyId: "c", syncedAt: 0, changeCount: 3 };
  it.each([
    ["unchanged", "unchanged", 3, "r1", "nothing"],
    ["changed", "unchanged", 4, "r1", "upload"],
    ["unchanged", "changed", 3, "r2", "download"],
    ["changed", "changed", 4, "r2", "conflict"],
    ["unchanged", "deleted", 3, null, "upload"],
    ["changed", "deleted", 4, null, "upload"],
  ] as const)(
    "this browser %s, synced copy %s",
    (_here, _there, changeCount, revision, decision) => {
      expect(decide({ changeCount, sync }, revision)).toBe(decision);
    },
  );

  it("uploads from a browser that never synced, or is in conflict with a synced copy", () => {
    expect(decide({ changeCount: 0, sync: null }, null)).toBe("upload");
    expect(decide({ changeCount: 0, sync: null }, "r1")).toBe("conflict");
  });
});

/** Two Boards and an Item. */
function sample(): State {
  const ctx = { newId: sequentialIds(), now: () => 1 };
  let state = emptyState();
  for (const op of [
    { kind: "createPile", name: "Articles" },
    { kind: "createBoard", name: "Games" },
    { kind: "createBoard", name: "Films" },
    { kind: "addItemsFromLines", text: "https://example.com/a" },
  ] as const)
    state = apply(state, op, ctx).state;
  return state;
}
const withItem = (state: State, fields: Partial<Item>): State => ({
  ...state,
  items: Object.fromEntries(
    Object.entries(state.items).map(([id, item]) => [
      id,
      { ...item, ...fields } as Item,
    ]),
  ),
});
const withSettings = (state: State, fields: Partial<Settings>): State => ({
  ...state,
  settings: { ...state.settings, ...fields },
});

describe("sameData (§17.5.3)", () => {
  it("ignores key order, undefined fields, fetched data and the device-only settings", () => {
    const state = sample();
    const reversed: State = {
      ...state,
      boards: Object.fromEntries(Object.entries(state.boards).reverse()),
    };
    expect(sameData(state, reversed)).toBe(true);
    expect(sameData(state, withItem(state, { type: undefined } as never))).toBe(
      true,
    );
    expect(
      sameData(
        state,
        withItem(state, {
          preview: { title: "A", site: "example.com", fetchedAt: 1 },
          providerTags: ["x"],
          completionTimes: { normally: 60, gameId: "1", fetchedAt: 1 },
          updatedAt: 9,
        }),
      ),
    ).toBe(true);
    expect(
      sameData(
        state,
        withSettings(state, {
          theme: "dark",
          activeBoardId: null,
          pilesPanelWidth: 400,
        }),
      ),
    ).toBe(true);
  });

  it("sees a difference in the user's data", () => {
    const state = sample();
    const [first, second] = state.settings.boardOrder as [string, string];
    expect(sameData(state, withItem(state, { userTags: ["x"] }))).toBe(false);
    expect(sameData(state, withItem(state, { manualCompletionTime: 60 }))).toBe(
      false,
    );
    expect(sameData(state, { ...state, items: {} })).toBe(false);
    const [articles] = Object.values(state.piles);
    for (const option of [
      { type: "game" },
      { useSharedMetadata: true },
    ] as const)
      expect(
        sameData(state, {
          ...state,
          piles: { [articles!.id]: { ...articles!, ...option } },
        }),
      ).toBe(false);
    expect(
      sameData(state, withSettings(state, { boardOrder: [second, first] })),
    ).toBe(false);
    expect(
      sameData(state, {
        ...state,
        boards: {
          ...state.boards,
          [first]: { ...state.boards[first]!, name: "Other" },
        },
      }),
    ).toBe(false);
  });
});

describe("withDeviceSettings (§17.4)", () => {
  it("keeps this browser's device-only settings and takes the copy's others", () => {
    const copy = withSettings(sample(), {
      theme: "light",
      pilesPanelWidth: 500,
      storeCountry: "DE",
    });
    const second = copy.settings.boardOrder[1]!;
    const own: Settings = {
      ...emptyState().settings,
      theme: "dark",
      pilesPanelOpen: false,
      openPileId: "no-pile",
      activeBoardId: second,
      storeCountry: "RO",
    };
    expect(withDeviceSettings(copy, own).settings).toEqual({
      ...copy.settings,
      theme: "dark",
      pilesPanelOpen: false,
      pilesPanelWidth: undefined,
      openPileId: "no-pile",
      activeBoardId: second,
    });
  });

  it("opens the first Board and My pile when its own are gone", () => {
    const copy = sample();
    const own = { ...copy.settings, openPileId: "gone", activeBoardId: "gone" };
    expect(withDeviceSettings(copy, own).settings).toMatchObject({
      openPileId: "my-pile",
      activeBoardId: copy.settings.boardOrder[0],
    });
    expect(withDeviceSettings(emptyState(), own).settings.activeBoardId).toBe(
      null,
    );
  });
});
