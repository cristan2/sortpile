import {
  isPile,
  MY_PILE_ID,
  NO_OPEN_PILE_ID,
  type Settings,
  type State,
} from "@sortpile/core";

/** The settings that stay on each device (§17.4): changing one isn't a change, and a download keeps them. */
const DEVICE_ONLY = [
  "theme",
  "pilesPanelOpen",
  "pilesPanelWidth",
  "openPileId",
  "activeBoardId",
] as const satisfies readonly (keyof Settings)[];

type DeviceOnly = (typeof DEVICE_ONLY)[number];

export function isDeviceOnly(key: keyof Settings): key is DeviceOnly {
  return (DEVICE_ONLY as readonly string[]).includes(key);
}

/** The Settings that Sync keeps the same in every browser. */
export function sharedSettings(settings: Settings): Omit<Settings, DeviceOnly> {
  // The cast is needed: `Object.fromEntries` loses the keys.
  return Object.fromEntries(
    Object.entries(settings).filter(
      ([key]) => !isDeviceOnly(key as keyof Settings),
    ),
  ) as Omit<Settings, DeviceOnly>;
}

/**
 * A State downloaded, loaded again or changed by another tab, with the device-only settings this tab has
 * (§17.4). When its active Board isn't in the
 * State, the first Board is opened; when its open Pile isn't, My pile.
 */
export function withDeviceSettings(state: State, own: Settings): State {
  const { boards } = state;
  const { boardOrder } = state.settings;
  const { theme, pilesPanelOpen, pilesPanelWidth, openPileId, activeBoardId } =
    own;
  const hasPile =
    openPileId === null ||
    openPileId === NO_OPEN_PILE_ID ||
    isPile(state, openPileId);
  const hasBoard =
    activeBoardId !== null && Object.hasOwn(boards, activeBoardId);
  return {
    ...state,
    settings: {
      ...sharedSettings(state.settings),
      theme,
      pilesPanelOpen,
      ...(pilesPanelWidth === undefined ? {} : { pilesPanelWidth }),
      openPileId: hasPile ? openPileId : MY_PILE_ID,
      activeBoardId: hasBoard ? activeBoardId : (boardOrder[0] ?? null),
    },
  };
}
