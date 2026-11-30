import { expect, test } from '@playwright/test';
import { freshRepo, seed, unlock } from './support';

test.beforeEach(async ({ page }) => {
  await unlock(page);
});

test('a project can be added with the keyboard alone, with focus always visible', async ({ page }) => {
  const root = await freshRepo('keyboard');
  // From the top of the page: the home link, then the path field.
  await page.keyboard.press('Tab');
  await expect(page.getByRole('link', { name: 'AX Workbench' })).toBeFocused();
  await page.keyboard.press('Tab');
  // Any project links come before the form, so tab until the field is reached.
  for (let i = 0; i < 50 && !(await page.getByLabel('Repository path').evaluate(el => el === document.activeElement)); i += 1) {
    await page.keyboard.press('Tab');
  }
  const path = page.getByLabel('Repository path');
  await expect(path).toBeFocused();
  const ring = await path.evaluate(el => getComputedStyle(el).boxShadow);
  expect(ring, 'the focused field shows a ring').not.toBe('none');

  await page.keyboard.type(root);
  await page.keyboard.press('Tab');
  await expect(page.getByLabel('Name (optional)')).toBeFocused();
  await page.keyboard.type('Keyboard service');
  await page.keyboard.press('Enter');
  await expect(page.getByRole('link', { name: /Keyboard service/ })).toBeVisible();
});

test('a task can be opened and saved with the keyboard alone', async ({ page }) => {
  const { project } = await seed(page, 'Keys service', { task: { title: 'Keyboard task', checks: ['First'] } });
  await page.goto(`/projects/${project.id}`);
  const link = page.getByRole('link', { name: /Keyboard task/ });
  await link.focus();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('heading', { name: 'Keyboard task' })).toBeVisible();

  await page.getByLabel('Phase').focus();
  await page.keyboard.press('ArrowDown');
  await expect(page.getByLabel('Phase')).toHaveValue('load-context');
  await page.getByRole('button', { name: 'Save changes' }).focus();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('status')).toHaveText(/^Saved /);
  await page.reload();
  await expect(page.locator('[aria-current="step"]')).toHaveText('Load context');
});
