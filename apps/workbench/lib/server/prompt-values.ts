import { lstat, readdir } from 'node:fs/promises';
import { join } from 'node:path';
import { phaseTitle } from '@ax-harness/core';
import type { SessionRecord, TaskRecord, TemplateValues, WorkbenchProject } from '@ax-harness/core';

/**
 * Values for a prompt template, taken from the task, its project and its sessions.
 *
 * Project instructions are listed by name only. The assistant reads them itself in
 * the project; the workbench does not copy file contents into a prompt. Only
 * regular files directly at the expected paths count, so a link out of the project
 * is not followed and not listed.
 */

const INSTRUCTION_FILES = ['AGENTS.md', 'CLAUDE.md', '.ax/project.yaml'];
const CONTEXT_DIRECTORY = '.ax/context';
const MAX_CONTEXT_FILES = 32;

async function regularFile(path: string): Promise<boolean> {
  try {
    return (await lstat(path)).isFile();
  } catch {
    return false;
  }
}

export async function instructionFiles(root: string): Promise<string[]> {
  const found: string[] = [];
  for (const name of INSTRUCTION_FILES) {
    if (await regularFile(join(root, ...name.split('/')))) found.push(name);
  }
  try {
    const directory = join(root, ...CONTEXT_DIRECTORY.split('/'));
    if ((await lstat(directory)).isDirectory()) {
      const names = (await readdir(directory)).filter(name => /^[\w.-]+\.md$/.test(name)).sort().slice(0, MAX_CONTEXT_FILES);
      for (const name of names) {
        if (await regularFile(join(directory, name))) found.push(`${CONTEXT_DIRECTORY}/${name}`);
      }
    }
  } catch {
    // no context directory
  }
  return found;
}

function checks(task: TaskRecord): string {
  return task.acceptanceChecks.map(check => `- [${check.state}] ${check.text}`).join('\n');
}

/** A compact rendering of the latest result for the task, labelled as unverified. */
export function previousResult(sessions: readonly SessionRecord[]): string {
  const latest = sessions
    .filter(session => session.result !== null)
    .sort((a, b) => b.result!.producedAt.localeCompare(a.result!.producedAt))[0];
  if (!latest?.result) return '';
  const result = latest.result;
  const lines = [`(unverified summary from session ${latest.id}, status ${result.status})`, `Goal: ${result.goal}`];
  if (result.decisions.length) lines.push(`Decisions: ${result.decisions.join('; ')}`);
  if (result.blockers.length) lines.push(`Blockers: ${result.blockers.join('; ')}`);
  if (result.nextSteps.length) lines.push(`Next steps: ${result.nextSteps.join('; ')}`);
  return lines.join('\n');
}

export async function templateValues(task: TaskRecord, project: WorkbenchProject | undefined, sessions: readonly SessionRecord[]): Promise<TemplateValues> {
  const values: TemplateValues = {
    'task.title': task.title,
    'task.description': task.description,
    'task.acceptanceChecks': checks(task),
    'task.phase': phaseTitle(task.phase),
    'previous.result': previousResult(sessions),
  };
  // Without a registered project the project values stay missing, which blocks sending.
  if (project) {
    values['project.name'] = project.name;
    values['project.root'] = project.root;
    values['project.instructions'] = (await instructionFiles(project.root)).join(', ');
  }
  return values;
}
