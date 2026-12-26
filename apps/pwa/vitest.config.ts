import { defineConfig } from 'vitest/config';

// Its own file so unit tests skip the PWA build plugins, and leave e2e/ to Playwright.
export default defineConfig({
  define: { __BUILD_TIME__: JSON.stringify('2026-01-01T00:00:00Z') },
  test: { include: ['test/**/*.test.ts'] },
});
