import { mkdir, mkdtemp, realpath, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, type Page } from '@playwright/test';

/*
 * Shared between the Playwright configuration, its global setup and the specs.
 * Everything lives under one throwaway directory, so a browser run never touches the
 * person's real workbench records, and it uses its own port so it never talks to a
 * workbench they have open.
 */
export const PORT = 4318;
export const ORIGIN = `http://127.0.0.1:${PORT}`;
export const TOKEN = `e2e-${'0123456789abcdef'.repeat(4)}`;
export const SCRATCH = join(tmpdir(), 'ax-workbench-e2e');
export const HOME = join(SCRATCH, 'home');
export const REPOS = join(SCRATCH, 'repos');

export async function unlock(page: Page): Promise<void> {
  await page.goto(`/unlock?token=${TOKEN}`);
  await expect(page).toHaveURL(`${ORIGIN}/`);
}

/** A fresh synthetic Spring Boot repository, so every test registers its own root. */
export async function freshRepo(label: string): Promise<string> {
  await mkdir(REPOS, { recursive: true });
  const root = await mkdtemp(join(REPOS, `${label}-`));
  await mkdir(join(root, 'src', 'main', 'java'), { recursive: true });
  await writeFile(join(root, 'pom.xml'), '<project><modelVersion>4.0.0</modelVersion><artifactId>demo</artifactId></project>\n');
  return realpath(root);
}

export interface Seeded {
  project: { id: string; name: string; root: string };
  task?: { id: string };
}

/** Creates records through the workbench's own API, with the page's cookie. */
export async function seed(page: Page, name: string, options: { root?: string; task?: { title: string; checks?: string[] } } = {}): Promise<Seeded> {
  const root = options.root ?? (await freshRepo(name.toLowerCase().replace(/[^a-z0-9]+/g, '-')));
  const headers = { origin: ORIGIN };
  const added = await page.request.post('/api/projects', { headers, data: { root, name } });
  expect(added.status(), await added.text()).toBe(201);
  const { project } = (await added.json()) as { project: Seeded['project'] };
  if (!options.task) return { project };
  const created = await page.request.post('/api/tasks', {
    headers,
    data: { projectId: project.id, title: options.task.title, acceptanceChecks: options.task.checks ?? [] },
  });
  expect(created.status(), await created.text()).toBe(201);
  const { task } = (await created.json()) as { task: { id: string } };
  return { project, task };
}
