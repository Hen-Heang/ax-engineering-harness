import { expect, test } from '@playwright/test';
import { unlock } from './support';

const references = [
  '', '/architecture', '/workflow', '/profiles', '/agents', '/skills',
  '/tools', '/policies', '/quality', '/evals', '/runs', '/projects', '/config', '/docs',
];

test('the local engineering reference preserves all console views', async ({ page }) => {
  await unlock(page);
  for (const suffix of references) {
    const path = '/engineering' + suffix;
    const response = await page.goto(path);
    expect(response?.status(), path).toBe(200);
    await expect(page.getByRole('heading', { level: 1 }), path).toBeVisible();
    await expect(page.locator('main')).toHaveCount(1);
    await expect(page.getByRole('navigation', { name: 'Engineering reference' })).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1), path).toBe(true);
  }
});

test('configuration details stay inside the protected engineering namespace', async ({ page }) => {
  await unlock(page);
  await page.goto('/engineering/config');
  const entry = page.locator('a[href^="/engineering/config/"]').first();
  await expect(entry).toBeVisible();
  await entry.click();
  await expect(page).toHaveURL(/\/engineering\/config\//);
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  const missing = await page.goto('/engineering/config/invalid/invalid');
  expect(missing?.status()).toBe(404);
});
