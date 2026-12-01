import { expect, test } from '@playwright/test';
import { ORIGIN, seed, unlock } from './support';

/*
 * The application frame at desktop width: navigation, planned items, and the display
 * preferences a person can change. Narrow widths are covered by the responsive spec.
 */
test.beforeEach(async ({ page }) => {
  await unlock(page);
});

test('the sidebar lists only screens that exist, with New session first', async ({ page }) => {
  const nav = page.getByRole('navigation', { name: 'Main' });
  const sidebar = page.getByRole('complementary', { name: 'Axweft' });
  await expect(sidebar.getByRole('link', { name: 'New session' })).toHaveAttribute('href', '/');
  for (const name of ['Home', 'Tasks', 'AI Sessions', 'Prompt Library']) await expect(nav.getByRole('link', { name, exact: true })).toBeVisible();
  await expect(nav.getByRole('link', { name: 'Projects', exact: true })).toHaveAttribute('href', '/projects');
  await expect(page.getByRole('link', { name: 'Settings', exact: true })).toBeVisible();
  // Tools that have no screen yet are left out of the navigation entirely.
  for (const name of ['Workflows', 'Changes', 'Verification', 'Connections', 'Knowledge']) await expect(sidebar.getByText(name, { exact: true })).toHaveCount(0);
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
  // Icons keep their names for assistive technology.
  await expect(page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Projects' })).toBeVisible();
  // The project tree has no room in the rail; its filter goes with it.
  await expect(sidebar.getByRole('searchbox', { name: 'Filter projects, tasks and sessions' })).toBeHidden();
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

test('the project tree leads back to a task and its session, and remembers what is open', async ({ page }) => {
  const { project, task } = await seed(page, 'Tree service', { task: { title: 'Tree task' } });
  const started = await page.request.post('/api/sessions', {
    headers: { origin: ORIGIN },
    data: { taskId: task!.id, provider: 'manual', templateId: 'investigate', prompt: 'Read the order flow.' },
  });
  expect(started.status(), await started.text()).toBe(201);
  const { session } = (await started.json()) as { session: { id: string } };

  await page.goto('/tasks');
  const tree = page.getByRole('region', { name: 'Projects' });
  const projectToggle = tree.getByRole('button', { name: 'Tasks in Tree service' });
  await expect(projectToggle).toHaveAttribute('aria-expanded', 'false');
  await projectToggle.click();
  await expect(projectToggle).toHaveAttribute('aria-expanded', 'true');
  const tasks = tree.getByRole('list', { name: 'Tasks in Tree service' });
  await tasks.getByRole('button', { name: 'Sessions for Tree task' }).click();
  // Status in words, not only a dot: a manual turn waits for a reply and is not "Running".
  const sessionLink = tasks.getByRole('link', { name: /Investigate.*Awaiting reply/ });
  await expect(sessionLink).toHaveAttribute('href', `/tasks/${task!.id}?session=${session.id}`);

  await page.reload();
  await expect(tree.getByRole('button', { name: 'Tasks in Tree service' })).toHaveAttribute('aria-expanded', 'true');
  await expect(sessionLink).toBeVisible();
  await sessionLink.click();
  await expect(page).toHaveURL(new RegExp(`/tasks/${task!.id}\\?session=${session.id}$`));
  await expect(sessionLink).toHaveAttribute('aria-current', 'page');
  await expect(page.getByRole('heading', { name: 'Tree task', level: 1 })).toBeVisible();

  // Filtering opens every match and says when nothing matches.
  const filter = tree.getByRole('searchbox', { name: 'Filter projects, tasks and sessions' });
  await filter.fill('tree task');
  await expect(tree.getByRole('link', { name: 'Tree task' })).toBeVisible();
  await filter.fill('no such thing');
  await expect(tree.getByRole('status')).toHaveText('No matches for “no such thing”.');
  await filter.press('Escape');
  await expect(filter).toHaveValue('');

  // A project's + starts a task there.
  await tree.getByRole('link', { name: 'New task in Tree service' }).click();
  await expect(page).toHaveURL(`${ORIGIN}/?project=${project.id}`);
  await expect(page.getByLabel('Project', { exact: true })).toHaveValue(project.id);
});
