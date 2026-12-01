import { expect, test } from '@playwright/test';
import { seed, unlock } from './support';

/*
 * The application frame at desktop width: navigation, planned items, and the display
 * preferences a person can change. Narrow widths are covered by the responsive spec.
 */
test.beforeEach(async ({ page }) => {
  await unlock(page);
});

test('only implemented screens are links; planned ones say so and cannot be focused', async ({ page }) => {
  const nav = page.getByRole('navigation', { name: 'Main' });
  const sidebar = page.getByRole('complementary', { name: 'Axweft' });
  for (const name of ['Home', 'Tasks', 'Projects', 'AI Sessions', 'Prompt Library']) await expect(nav.getByRole('link', { name })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Settings', exact: true })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Workflows', exact: true })).toHaveCount(0);
  await expect(sidebar.getByText('Workflows', { exact: true })).toBeVisible();
  // Planned tools that have no screen yet are left out of the navigation entirely.
  for (const name of ['Changes', 'Verification', 'Connections', 'Knowledge']) await expect(sidebar.getByText(name, { exact: true })).toHaveCount(0);
  await nav.getByRole('link', { name: 'Tasks' }).click();
  await expect(nav.getByRole('link', { name: 'Tasks' })).toHaveAttribute('aria-current', 'page');
  await expect(page.getByRole('heading', { name: 'Tasks', level: 1 })).toBeVisible();
});

test('the sidebar collapses to an icon rail and stays collapsed after a reload', async ({ page }) => {
  const sidebar = page.getByRole('complementary', { name: 'Axweft' });
  const brand = sidebar.getByRole('link', { name: 'Axweft' });
  await expect(brand.locator('svg')).toHaveAttribute('aria-hidden', 'true');
  const collapse = page.getByRole('button', { name: 'Collapse sidebar' });
  await expect(collapse).toHaveAttribute('aria-expanded', 'true');
  await collapse.click();
  const expand = page.getByRole('button', { name: 'Expand sidebar' });
  await expect(expand).toHaveAttribute('aria-expanded', 'false');
  expect((await sidebar.boundingBox())!.width).toBeLessThan(80);
  await expect(brand).toBeHidden();
  // Icons keep their names for assistive technology, and planned items leave the rail.
  await expect(page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Projects' })).toBeVisible();
  await expect(sidebar.getByText('Workflows', { exact: true })).toBeHidden();
  // The engineering reference is one icon in the rail, opening its overview.
  await expect(page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Engineering' })).toHaveAttribute('href', '/engineering');
  await expect(page.getByRole('button', { name: 'Engineering' })).toBeHidden();

  await page.reload();
  await expect(page.getByRole('button', { name: 'Expand sidebar' })).toBeVisible();
  await page.getByRole('button', { name: 'Expand sidebar' }).click();
  expect((await sidebar.boundingBox())!.width).toBeGreaterThan(200);
});

test('the theme can be set explicitly and survives a reload', async ({ page }) => {
  await page.emulateMedia({ colorScheme: 'light' });
  const theme = page.getByRole('group', { name: 'Theme' });
  await theme.getByRole('button', { name: 'Dark' }).click();
  await expect(page.locator('html')).toHaveClass(/dark/);
  await expect(theme.getByRole('button', { name: 'Dark' })).toHaveAttribute('aria-pressed', 'true');
  await page.reload();
  await expect(page.locator('html')).toHaveClass(/dark/);
  await page.getByRole('group', { name: 'Theme' }).getByRole('button', { name: 'System' }).click();
  await expect(page.locator('html')).not.toHaveClass(/dark/);
});

test('the task context panel can be put away and stays away', async ({ page }) => {
  const { task } = await seed(page, 'Context service', { task: { title: 'Context task' } });
  await page.goto(`/tasks/${task!.id}`);
  const panel = page.locator('#task-context');
  await expect(panel).toBeVisible();
  await expect(panel).toContainText('Context service');
  await page.getByRole('button', { name: 'Hide context panel' }).click();
  await expect(panel).toBeHidden();
  await page.reload();
  await expect(panel).toBeHidden();
  await page.getByRole('button', { name: 'Show context panel' }).click();
  await expect(panel).toBeVisible();
});
