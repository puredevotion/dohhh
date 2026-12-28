import { defineConfig, devices } from '@playwright/test';

/**
 * Runs the real vite dev server (not a mocked one) - the game logic lives in
 * `@dohhh/engine`/`@dohhh/net`, not in test doubles, so anything short of the
 * actual app under test would just be re-testing our own stubs.
 */
export default defineConfig({
  testDir: './e2e',
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 2 : 0,
  reporter: 'list',
  use: {
    baseURL: 'http://localhost:4319',
    trace: 'on-first-retry',
    launchOptions: {
      // Lets phones in one test connect to each other: by default Chromium hides
      // loopback addresses from the peers. See e2e/phones.ts.
      args: ['--allow-loopback-in-peer-connection', '--disable-features=WebRtcHideLocalIpsWithMdns'],
    },
  },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],
  webServer: {
    // Preview (not dev) so the PWA service worker registration and build
    // output match what actually ships, and so startup is fast and quiet.
    command: 'pnpm build && pnpm preview --port 4319 --strictPort',
    url: 'http://localhost:4319',
    reuseExistingServer: !process.env.CI,
    timeout: 60_000,
  },
});
