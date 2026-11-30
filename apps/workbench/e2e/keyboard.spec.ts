import { expect, test, type Page } from '@playwright/test';
import { freshRepo, lifecycleState, seed, unlock } from './support';

test.beforeEach(async ({ page }) => {
  await unlock(page);
});

async function tabUntil(page: Page, done: () => Promise<boolean>, onEach?: () => Promise<void>) {
  for (let i = 0; i < 60 && !(await done()); i += 1) {
    await onEach?.();
    await page.keyboard.press('Tab');
  }
}

test('the first Tab offers a skip link that moves focus to the page', async ({ page }) => {
  await page.keyboard.press('Tab');
  const skip = page.getByRole('link', { name: 'Skip to content' });
  await expect(skip).toBeFocused();
  await expect(skip).toBeVisible();
  await page.keyboard.press('Enter');
  await expect(page.locator('#main')).toBeFocused();
});

test('a project can be added with the keyboard alone, with focus always visible', async ({ page }) => {
  const root = await freshRepo('keyboard');
  await page.goto('/projects');
  const path = page.getByLabel('Repository path');
  const toggle = page.getByRole('button', { name: 'Register project' });
  // Tab forward; if the register form is still closed when its button is reached, open it.
  await tabUntil(
    page,
    () => path.evaluate(el => el === document.activeElement).catch(() => false),
    async () => {
      if (await toggle.evaluate(el => el === document.activeElement).catch(() => false)) await page.keyboard.press('Enter');
    },
  );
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

test('a task can be opened, advanced and edited with the keyboard alone', async ({ page }) => {
  const { project } = await seed(page, 'Keys service', { task: { title: 'Keyboard task', checks: ['First'] } });
  await page.goto(`/projects/${project.id}`);
  const link = page.getByRole('link', { name: /Keyboard task/ });
  await link.focus();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('heading', { name: 'Keyboard task', level: 1 })).toBeVisible();

  const next = page.getByRole('button', { name: 'Move to Load context' });
  await next.focus();
  expect(await next.evaluate(el => getComputedStyle(el).boxShadow), 'the focused button shows a ring').not.toBe('none');
  await page.keyboard.press('Enter');
  await expect(lifecycleState(page)).toHaveText('Load context');

  await page.getByRole('button', { name: 'Edit task' }).focus();
  await page.keyboard.press('Enter');
  await page.getByLabel('Phase').focus();
  await page.keyboard.press('ArrowDown');
  await expect(page.getByLabel('Phase')).toHaveValue('investigate');
  await page.getByRole('button', { name: 'Save changes' }).focus();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('status').filter({ hasText: /^Saved / })).toBeVisible();
  await page.reload();
  await expect(lifecycleState(page)).toHaveText('Investigate');
});
