import { defineConfig } from "vitest/config";

// One run covers core, server and the build-plan scripts (SPEC §14.3), and `web`'s and `extension`'s modules that
// need no browser.
// The web app itself is tested with Playwright (`npm run e2e`).
export default defineConfig({
  test: {
    include: [
      "packages/{core,server,web,extension}/src/**/*.test.ts",
      "scripts/**/*.test.ts",
    ],
  },
});
