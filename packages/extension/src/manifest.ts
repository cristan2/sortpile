// What each browser is told of the extension (SPEC §19.6).
import { ICON_SIZES, iconFiles } from "./iconFiles.ts";

/** The browsers that need a folder of their own. `chromium` is for Chrome, Opera and Edge. */
export const TARGETS = ["firefox", "chromium"] as const;
export type Target = (typeof TARGETS)[number];

/** Where sortpile is, for a normal build and for a development one (§19.6.2). A pattern covers every port. */
export const SORTPILE_PAGES = {
  production: ["https://sortpile.fly.dev/*"],
  development: ["http://localhost/*", "http://127.0.0.1/*"],
} as const;
export type Mode = keyof typeof SORTPILE_PAGES;

/** The page that opens sortpile. `npm run dev` serves a development one. */
export const SORTPILE_HOME = {
  production: "https://sortpile.fly.dev/",
  development: "http://127.0.0.1:5173/",
} as const satisfies Record<Mode, string>;

/** The scripts that the build makes, by the names the manifest gives them. */
export const BACKGROUND_SCRIPT = "background.js";
export const BRIDGE_SCRIPT = "bridge.js";
/** The pages that the build makes, likewise. */
export const MENU_PAGE = "menu.html";
export const SETTINGS_PAGE = "settings.html";
/** The menu's page as the save panel, whatever the settings say; with `=` and a tab's id, in a window of its own. */
export const PANEL_FOR_TAB = "panel";
export const PANEL_PAGE = `${MENU_PAGE}?${PANEL_FOR_TAB}`;

/**
 * The keyboard shortcut that does what a click on the icon does, until the user changes it in the browser (default).
 * Firefox, Chrome and Opera don't use it on Windows.
 */
const SHORTCUT = "Alt+Q";

/** The first Firefox that knows `data_collection_permissions`. */
const OLDEST_FIREFOX = "140.0";
/** The first Chromium where an extension may open its own menu (`action.openPopup`). */
const OLDEST_CHROMIUM = "127";
/** Firefox keeps an add-on's data and its updates by this id, so it never changes. */
const FIREFOX_ID = "extension@sortpile.fly.dev";

export function manifestOf(target: Target, mode: Mode, version: string) {
  const pages = [...SORTPILE_PAGES[mode]];
  return {
    manifest_version: 3,
    name: mode === "production" ? "sortpile" : "sortpile (development)",
    version,
    description: "Saves the page you are on to sortpile.",
    icons: iconFiles("resting", ICON_SIZES),
    // `activeTab` gives the page clicked on, and nothing before the click. Never all sites (ADR 0009).
    permissions: ["activeTab", "contextMenus", "scripting", "storage"],
    host_permissions: pages,
    // What is saved from a private window would outlive it.
    incognito: "not_allowed",
    // The background script takes the page away while a click is to save at once (§19.1.1).
    action: {
      default_title: "Save to sortpile",
      default_popup: MENU_PAGE,
      default_icon: iconFiles("resting"),
    },
    commands: { _execute_action: { suggested_key: { default: SHORTCUT } } },
    options_ui: { page: SETTINGS_PAGE, open_in_tab: true },
    content_scripts: [
      { matches: pages, js: [BRIDGE_SCRIPT], run_at: "document_start" },
    ],
    ...(target === "firefox"
      ? {
          background: { scripts: [BACKGROUND_SCRIPT] },
          browser_specific_settings: {
            gecko: {
              id: FIREFOX_ID,
              strict_min_version: OLDEST_FIREFOX,
              data_collection_permissions: { required: ["none"] },
            },
          },
        }
      : {
          background: { service_worker: BACKGROUND_SCRIPT },
          minimum_chrome_version: OLDEST_CHROMIUM,
        }),
  };
}
