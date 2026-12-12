import { defineConfig } from "@playwright/test";

/**
 * Browser end-to-end tests. They run against a locally running
 * frontend + backend (see README "Tests") with a fake camera and
 * microphone, so meeting flows work without real devices.
 */
export default defineConfig({
  testDir: "./e2e",
  timeout: 60_000,
  retries: 0,
  use: {
    baseURL: process.env.E2E_BASE_URL ?? "http://localhost:3000",
    launchOptions: {
      args: [
        "--use-fake-device-for-media-stream",
        "--use-fake-ui-for-media-stream",
      ],
    },
  },
});
