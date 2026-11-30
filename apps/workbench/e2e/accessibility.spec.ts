import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { seed, unlock } from './support';

/**
 * Automated accessibility checks on every page, in both colour schemes, at every
 * width. axe finds a real subset of problems, not all of them: passing means no
 * automatically detectable WCAG 2.1 A/AA violation, not that the workbench is fully
 * accessible.
 */
async function violations(page: Page) {
  const results = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze();
  return results.violations.map(violation => ({
    id: violation.id,
    impact: violation.impact,
    nodes: violation.nodes.map(node => node.target.join(' ')).slice(0, 3),
  }));
}

for (const scheme of ['light', 'dark'] as const) {
  test(`every page has no detectable violations (${scheme})`, async ({ page }, info) => {
    await page.emulateMedia({ colorScheme: scheme });
    await unlock(page);
    const { project, task } = await seed(page, `A11y ${scheme} ${info.project.name}`, { task: { title: 'Accessible task', checks: ['First check'] } });

    for (const path of ['/', `/projects/${project.id}`, `/tasks/${task!.id}`]) {
      await page.goto(path);
      await page.waitForLoadState('networkidle');
      expect(await violations(page), `${path} (${scheme})`).toEqual([]);
    }

    // The error state is part of the page too.
    await page.goto('/');
    await page.getByLabel('Repository path').fill('relative');
    await page.getByRole('button', { name: 'Add project' }).click();
    await expect(page.getByRole('main').getByRole('alert')).toBeVisible();
    expect(await violations(page), `error state (${scheme})`).toEqual([]);
  });
}
