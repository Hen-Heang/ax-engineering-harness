import { defineConfig, devices } from '@playwright/test';
import { HOME, ORIGIN, PORT, TOKEN } from './e2e/support';

const chrome = devices['Desktop Chrome'];
const everyWidth = /(responsive|accessibility)\.spec\.ts/;
const once = /(access|journey|keyboard)\.spec\.ts/;

/**
 * Browser verification for the workbench.
 *
 * The server is started directly, not through the launcher, because the tests need a
 * secret they know; it still binds 127.0.0.1 only. Records go to a scratch directory
 * that global setup empties, and the port differs from the default so a workbench the
 * person has open is never touched.
 *
 * The workbench keeps state on disk, so tests run one at a time against one server and
 * each creates its own uniquely named projects rather than depending on order.
 * The widths are the ones the UI rule names: 1440, 1024, 768 and 375.
 */
export default defineConfig({
  testDir: './e2e',
  globalSetup: './e2e/global-setup.ts',
  fullyParallel: false,
  workers: 1,
  forbidOnly: true,
  retries: 0,
  reporter: [['list']],
  timeout: 30_000,
  expect: { timeout: 10_000 },
  use: { baseURL: ORIGIN, trace: 'off' },
  projects: [
    { name: 'desktop', testMatch: [everyWidth, once], use: { ...chrome, viewport: { width: 1440, height: 900 } } },
    { name: 'laptop', testMatch: [everyWidth], use: { ...chrome, viewport: { width: 1024, height: 768 } } },
    { name: 'tablet', testMatch: [everyWidth], use: { ...chrome, viewport: { width: 768, height: 1024 } } },
    { name: 'mobile', testMatch: [everyWidth], use: { ...chrome, viewport: { width: 375, height: 812 } } },
  ],
  webServer: {
    command: `npx next start --hostname 127.0.0.1 --port ${PORT}`,
    url: `${ORIGIN}/unlock`,
    // A 403 from /unlock means the server is up; Playwright treats any status below 404 as ready.
    reuseExistingServer: false,
    timeout: 120_000,
    env: { AX_WORKBENCH_TOKEN: TOKEN, AX_WORKBENCH_HOME: HOME, NEXT_TELEMETRY_DISABLED: '1' },
  },
});
