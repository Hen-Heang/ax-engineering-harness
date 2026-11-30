import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { expect, test } from '@playwright/test';
import { freshRepo, HOME, ORIGIN, REPOS, seed, unlock } from './support';

test.beforeEach(async ({ page }) => {
  await unlock(page);
});

test('adding a project explains every refusal, then lists the project', async ({ page }) => {
  const root = await freshRepo('journey');
  const path = page.getByLabel('Repository path');
  const name = page.getByLabel('Name (optional)');
  const add = page.getByRole('button', { name: 'Add project' });
  const error = page.getByRole('main').getByRole('alert');

  const file = join(REPOS, 'not-a-directory.txt');
  await writeFile(file, 'x');
  const refusals: [string, RegExp][] = [
    ['orders-service', /Use an absolute path/],
    [join(REPOS, 'does-not-exist'), /No directory exists at that path/],
    [file, /That path is a file, not a directory/],
    [HOME, /belongs to the workbench’s own records/],
  ];
  for (const [input, message] of refusals) {
    await path.fill(input);
    await add.click();
    await expect(error).toHaveText(message);
    await expect(path).toHaveAttribute('aria-invalid', 'true');
  }

  await path.fill(root);
  await name.fill('Journey service');
  await add.click();
  await expect(error).toHaveCount(0);
  await expect(path).toHaveValue('');
  const listed = page.getByRole('link', { name: /Journey service/ });
  await expect(listed).toBeVisible();
  await expect(listed).toContainText('0 open');
  await expect(listed).toContainText(root);

  await path.fill(root);
  await add.click();
  await expect(error).toHaveText(/already registered as “Journey service”/);
});

test('a task goes from creation through edits, and every change survives a reload', async ({ page }) => {
  const { project } = await seed(page, 'Lifecycle service');
  await page.goto(`/projects/${project.id}`);

  await expect(page.getByRole('heading', { name: 'Lifecycle service' })).toBeVisible();
  await expect(page.getByText('No tasks for this project yet.')).toBeVisible();
  await expect(page.getByText('Java sources live in src/main/java')).toBeVisible();

  // The browser itself refuses an empty title before anything is sent.
  await page.getByRole('button', { name: 'Create task' }).click();
  await expect(page).toHaveURL(new RegExp(`/projects/${project.id}$`));

  await page.getByLabel('Title').fill('Add order cancellation');
  await page.getByLabel('Description').fill('Cancel before shipping.\nService layer only.');
  await page.getByLabel('Acceptance checks').fill('Unit tests pass\n\nNo unrelated edits\n');
  await page.getByRole('button', { name: 'Create task' }).click();

  await expect(page).toHaveURL(/\/tasks\/task-[0-9a-f]{10}$/);
  const taskUrl = page.url();
  await expect(page.getByRole('heading', { name: 'Add order cancellation' })).toBeVisible();
  await expect(page.getByLabel('Description')).toHaveValue('Cancel before shipping.\nService layer only.');
  await expect(page.locator('[aria-current="step"]')).toHaveText('Requirement');

  // Only the current phase and the lifecycle's permitted next step are offered.
  const phase = page.getByLabel('Phase');
  await expect(phase.locator('option')).toHaveText(['Requirement (current)', 'Load context']);
  await expect(page.getByLabel('Check 1 text')).toHaveValue('Unit tests pass');
  await expect(page.getByLabel('Check 2 text')).toHaveValue('No unrelated edits');
  await expect(page.getByLabel('Check 1 state')).toHaveValue('unrun');
  await expect(page.getByLabel('Check 3 text')).toHaveCount(0);

  await phase.selectOption('load-context');
  await page.getByLabel('Status').selectOption('blocked');
  await page.getByLabel('Check 1 state').selectOption('passed');
  await page.getByLabel('Check 2 state').selectOption('failed');
  await page.getByLabel('New acceptance check').fill('Docs updated');
  await page.getByLabel('New acceptance check').press('Enter');
  await expect(page.getByLabel('Check 3 text')).toHaveValue('Docs updated');
  await page.getByRole('button', { name: 'Save changes' }).click();
  await expect(page.getByRole('status')).toHaveText(/^Saved /);

  await page.reload();
  await expect(page.locator('[aria-current="step"]')).toHaveText('Load context');
  await expect(page.getByLabel('Phase').locator('option')).toHaveText(['Load context (current)', 'Investigate']);
  await expect(page.getByLabel('Status')).toHaveValue('blocked');
  await expect(page.locator('[data-slot="badge"]', { hasText: 'Blocked' })).toBeVisible();
  await expect(page.getByLabel('Check 1 state')).toHaveValue('passed');
  await expect(page.getByLabel('Check 2 state')).toHaveValue('failed');
  await expect(page.getByLabel('Check 3 state')).toHaveValue('unrun');

  // Removing a check and saving removes it for good.
  await page.getByRole('button', { name: 'Remove' }).nth(1).click();
  await page.getByRole('button', { name: 'Save changes' }).click();
  await expect(page.getByRole('status')).toHaveText(/^Saved /);
  await page.reload();
  await expect(page.getByLabel('Check 2 text')).toHaveValue('Docs updated');
  await expect(page.getByLabel('Check 3 text')).toHaveCount(0);

  // The project and project list summarise the task truthfully.
  await page.getByRole('link', { name: '← Lifecycle service' }).click();
  const row = page.getByRole('link', { name: /Add order cancellation/ });
  await expect(row).toContainText('Blocked');
  await expect(row).toContainText('Load context · 1/2 checks marked passed');
  await page.getByRole('link', { name: '← Projects' }).click();
  await expect(page.getByRole('link', { name: /Lifecycle service/ })).toContainText('1 open');

  await page.goto(taskUrl);
  await expect(page.getByRole('heading', { name: 'Add order cancellation' })).toBeVisible();
});

test('the server refuses a phase skip even if a request asks for one', async ({ page }) => {
  const { task } = await seed(page, 'Skip service', { task: { title: 'Try to skip' } });
  const skipped = await page.request.patch(`/api/tasks/${task!.id}`, { headers: { origin: ORIGIN }, data: { phase: 'implement' } });
  expect(skipped.status()).toBe(400);
  expect(((await skipped.json()) as { error: string }).error).toMatch(/does not permit moving/);
  await page.goto(`/tasks/${task!.id}`);
  await expect(page.locator('[aria-current="step"]')).toHaveText('Requirement');
});

test('a save that fails shows why and keeps what was typed', async ({ page }) => {
  const { task } = await seed(page, 'Failure service', { task: { title: 'Will fail to save' } });
  await page.goto(`/tasks/${task!.id}`);
  await page.route(`**/api/tasks/${task!.id}`, route => route.fulfill({ status: 500, contentType: 'application/json', body: '{"error":"The task could not be saved."}' }));
  await page.getByLabel('Title').fill('Edited but not saved');
  await page.getByRole('button', { name: 'Save changes' }).click();
  await expect(page.getByRole('main').getByRole('alert')).toHaveText('The task could not be saved.');
  await expect(page.getByLabel('Title')).toHaveValue('Edited but not saved');
  await page.unroute(`**/api/tasks/${task!.id}`);
});

test('a missing task or project is a not-found page', async ({ page }) => {
  for (const path of ['/tasks/task-0000000000', '/projects/nobody-000000']) {
    const response = await page.goto(path);
    expect(response?.status(), path).toBe(404);
  }
});

test('a damaged record is reported on the page, not hidden', async ({ page }) => {
  const { project } = await seed(page, 'Damaged service', { task: { title: 'Still readable' } });
  const damaged = join(HOME, 'tasks', 'task-damaged.json');
  await writeFile(damaged, '{ this is not json');
  try {
    await page.goto(`/projects/${project.id}`);
    await expect(page.getByRole('main').getByRole('alert')).toContainText('Some stored records could not be read');
    await expect(page.getByRole('main').getByRole('alert')).toContainText('task-damaged.json');
    await expect(page.getByRole('link', { name: /Still readable/ })).toBeVisible();
  } finally {
    const { rm } = await import('node:fs/promises');
    await rm(damaged, { force: true });
  }
});
