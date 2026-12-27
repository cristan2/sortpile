import { fileURLToPath } from "node:url";
import { defineConfig } from "@playwright/test";
import { BUILT_PORT, DEV_PORT, GATED_PORT } from "./e2e/ports.ts";
import { PASSWORD, SESSION_SECRET } from "./e2e/sign-in.ts";

/** Where the server finds the built web app from. */
const REPO_ROOT = fileURLToPath(new URL("../..", import.meta.url));

const PERFORMANCE_TESTS = "**/performance.test.ts";

/**
 * User-flow tests of the web app (SPEC §14.3). Run them with `npm run e2e`.
 *
 * The browser is Playwright's headless shell of Chromium, which `npm run e2e` downloads when it's
 * missing. Not Microsoft Edge: even headless, a run in it made Windows' explorer.exe leak about 1,700
 * GDI handles, and explorer.exe crashes at about 9,000. To use an installed browser anyway, such as
 * for `--headed`, set `SORTPILE_E2E_CHANNEL` (for example `msedge` or `chrome`).
 */
const channel = process.env["SORTPILE_E2E_CHANNEL"] ?? "bundled";

export default defineConfig({
  testDir: "./e2e",
  fullyParallel: true,
  forbidOnly: Boolean(process.env["CI"]),
  reporter: "list",
  use: {
    baseURL: `http://127.0.0.1:${DEV_PORT}`,
    ...(channel === "bundled" ? {} : { channel }),
    trace: "retain-on-failure",
  },
  projects: [
    // `teardown` rather than `dependencies` on the other side: it starts the timed tests once the
    // flows have finished, whether they passed or not.
    { name: "flows", testIgnore: PERFORMANCE_TESTS, teardown: "performance" },
    // Timed tests run alone and one at a time, so nothing competes with what they measure, and with
    // no trace, whose recording would be measured too. To run only them:
    // `npm run e2e -- --project=performance`.
    {
      name: "performance",
      testMatch: PERFORMANCE_TESTS,
      fullyParallel: false,
      workers: 1,
      use: { trace: "off" },
    },
  ],
  webServer: [
    {
      command: `npm run dev -- --port ${DEV_PORT} --strictPort`,
      url: `http://127.0.0.1:${DEV_PORT}`,
      reuseExistingServer: false,
    },
    {
      command: "npm run build && node packages/server/src/main.ts",
      cwd: REPO_ROOT,
      // No access control, even if the shell has it set: these tests don't sign in.
      env: {
        PORT: String(BUILT_PORT),
        SORTPILE_SESSION_SECRET: "",
        SORTPILE_PASSWORD: "",
      },
      url: `http://127.0.0.1:${BUILT_PORT}/api/health`,
      reuseExistingServer: false,
    },
    {
      // Starts after the server above is up, so the web app is built. Steam is off: no test may reach it.
      command: "node packages/server/src/main.ts",
      cwd: REPO_ROOT,
      env: {
        PORT: String(GATED_PORT),
        SORTPILE_SESSION_SECRET: SESSION_SECRET,
        SORTPILE_ORIGIN: `http://127.0.0.1:${GATED_PORT}`,
        SORTPILE_STEAM_SIGN_IN: "off",
        SORTPILE_PASSWORD: PASSWORD,
        SORTPILE_BLOCKED_STEAM_IDS: "",
      },
      url: `http://127.0.0.1:${GATED_PORT}/api/health`,
      reuseExistingServer: false,
    },
  ],
});
