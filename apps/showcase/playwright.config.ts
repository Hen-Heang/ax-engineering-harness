import { defineConfig, devices } from '@playwright/test';

const PORT = Number(process.env.SHOWCASE_E2E_PORT ?? 4319);
const chrome = devices['Desktop Chrome'];
const layoutOnly = /every page loads|site navigation reaches/;

/**
 * Browser checks against the exported files in out/, served as a static host would.
 * `npm run check` builds before it runs these; run the build first when calling
 * `playwright test` directly.
 */
export default defineConfig({
  testDir: './e2e',
  fullyParallel: false,
  workers: 1,
  forbidOnly: true,
  retries: 0,
  reporter: [['list']],
  timeout: 60_000,
  expect: { timeout: 10_000 },
  use: { baseURL: `http://127.0.0.1:${PORT}`, trace: 'off' },
  projects: [
    { name: 'desktop', use: { ...chrome, viewport: { width: 1440, height: 900 } } },
    { name: 'tablet', use: { ...chrome, viewport: { width: 768, height: 1024 } } },
    { name: 'mobile', use: { ...chrome, viewport: { width: 390, height: 844 } } },
    // Layout and navigation only at these two; the full suite runs at the three above.
    { name: 'laptop', grep: layoutOnly, use: { ...chrome, viewport: { width: 1024, height: 768 } } },
    { name: 'wide', grep: layoutOnly, use: { ...chrome, viewport: { width: 1920, height: 1080 } } },
  ],
  webServer: {
    command: 'node e2e/serve.mjs',
    url: `http://127.0.0.1:${PORT}/`,
    reuseExistingServer: false,
    timeout: 30_000,
    env: { SHOWCASE_E2E_PORT: String(PORT) },
  },
});
