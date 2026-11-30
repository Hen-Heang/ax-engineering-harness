import { expect, test, type Page } from '@playwright/test';
import { seed, unlock } from './support';

/**
 * Every page at every width: the page never scrolls sideways, and nothing pokes out
 * of the viewport unless it sits inside its own scroll container (the lifecycle strip
 * is one). A long repository path is used on purpose, because that is what broke the
 * layout once.
 */
async function noSidewaysScroll(page: Page, label: string) {
  const result = await page.evaluate(() => {
    const root = document.documentElement;
    const contained = (element: Element) => {
      for (let parent = element.parentElement; parent; parent = parent.parentElement) {
        const overflowX = getComputedStyle(parent).overflowX;
        if (overflowX === 'auto' || overflowX === 'scroll' || overflowX === 'hidden') return true;
      }
      return false;
    };
    const escapees = [...document.querySelectorAll('body *')]
      .filter(element => element.getBoundingClientRect().right > root.clientWidth + 1 && !contained(element))
      .map(element => `${element.tagName.toLowerCase()}.${String(element.className).slice(0, 40)}`)
      .slice(0, 5);
    return { scrollWidth: root.scrollWidth, clientWidth: root.clientWidth, escapees };
  });
  expect(result.scrollWidth, `${label} scrolls sideways`).toBeLessThanOrEqual(result.clientWidth + 1);
  expect(result.escapees, `${label} has content outside the viewport`).toEqual([]);
}

test('every page fits the viewport', async ({ page }, info) => {
  await unlock(page);
  const name = `Responsive ${info.project.name} service with a deliberately long display name`;
  const { project, task } = await seed(page, name, { task: { title: 'A task title long enough to wrap on a narrow phone screen', checks: ['A check whose text is long enough to need wrapping'] } });

  for (const [label, path] of [['projects', '/'], ['project', `/projects/${project.id}`], ['task', `/tasks/${task!.id}`]] as const) {
    await page.goto(path);
    await page.waitForLoadState('networkidle');
    await noSidewaysScroll(page, label);
  }

  // The primary action on each page is reachable without horizontal scrolling.
  const viewport = page.viewportSize()!;
  for (const [path, button] of [['/', 'Add project'], [`/projects/${project.id}`, 'Create task'], [`/tasks/${task!.id}`, 'Save changes']] as const) {
    await page.goto(path);
    const box = (await page.getByRole('button', { name: button }).boundingBox())!;
    expect(box.x + box.width, `${button} fits`).toBeLessThanOrEqual(viewport.width);
    expect(box.height, `${button} is a usable target`).toBeGreaterThanOrEqual(24);
  }
});
