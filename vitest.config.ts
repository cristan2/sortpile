import { defineConfig } from "vitest/config";

// One run covers core, server and the build-plan scripts (SPEC §14.3). `web` is tested with Playwright (`npm run e2e`).
export default defineConfig({
  test: {
    include: [
      "packages/{core,server}/src/**/*.test.ts",
      "scripts/**/*.test.ts",
    ],
  },
});
