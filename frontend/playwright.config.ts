import { defineConfig } from "@playwright/test";

/**
 * Browser end-to-end tests. They run against a locally running
 * frontend + backend (see README "Tests") with a fake camera and
 * microphone, so meeting flows work without real devices.
 */
export default defineConfig({
  testDir: "./e2e",
  timeout: 60_000,
  // One retry: demo sign-in is rate-limited per IP, so a full-suite
  // run can briefly starve a fresh browser context of its session.
  retries: 1,
  use: {
    // Full Chromium (not the headless shell): the shell does not
    // gather ICE-TCP candidates, which the SFU media tests need on
    // networks where UDP is unavailable.
    channel: "chromium",
    baseURL: process.env.E2E_BASE_URL ?? "http://localhost:3000",
    launchOptions: {
      args: [
        "--use-fake-device-for-media-stream",
        "--use-fake-ui-for-media-stream",
        // Local ICE candidates must carry real IPs: mDNS-obfuscated
        // host candidates cannot be reached by the local SFU/TURN
        // servers the media tests run against.
        "--disable-features=WebRtcHideLocalIpsWithMdns",
        // Local SFU/TURN test servers are reached over loopback.
        "--allow-loopback-in-peer-connection",
        "--no-sandbox",
      ],
    },
  },
});
