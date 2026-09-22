import { join, resolve } from 'node:path';
import { applyInit, claudePack, planInit, type AdapterPack } from '@ax-harness/core';
import { EXIT, type ExitCode, type Io } from '../io.js';
import { invocation } from '../invocation.js';
import { wrap } from '../text.js';
import type { ParsedArgs } from '../args.js';

/**
 * Adoption in two steps: propose, then apply.
 *
 * The default root is the current directory, because the intended use is `cd
 * my-project && ax init`. Planning is the default action for the same reason the
 * quality pipeline previews before it executes — a person should see exactly what
 * would be created in their repository before anything is.
 */
/**
 * The vendor workspaces an adoption writes.
 *
 * The CLI is the composition root, so the choice is made here. Core plans and writes
 * these files exactly like every other one — including refusing to replace any that
 * already exist — and gets no vendor import of its own in return.
 */
const PACKS: readonly AdapterPack[] = [claudePack];

export async function init(io: Io, args: ParsedArgs): Promise<ExitCode> {
  const write = args.has('--write');
  const profile = args.value('--profile');
  const name = args.value('--name');
  const root = resolve(args.positionals[0] ?? '.');
  const self = invocation();

  const plan = await planInit({
    root,
    packs: PACKS,
    ...(profile ? { profile } : {}),
    ...(name ? { name } : {}),
  });

  io.out('AX Project Init');
  io.out('');
  io.out(`Root: ${plan.root}`);
  io.out(`Detected: ${plan.detection.manifests.join(', ') || 'no build manifest'}`);
  io.out(`Project name: ${plan.name ?? 'undetermined'}`);
  io.out(`Profile: ${plan.profile ? `${plan.profile.id} (${plan.profile.source})` : 'none'}`);
  if (plan.candidates.length > 0) io.out(`Candidates: ${plan.candidates.join(', ')}`);

  // What was looked for, so the reader can judge the choice rather than trust it.
  for (const report of plan.confirmations) {
    if (report.status === 'not-required') continue;
    const detail = report.status === 'confirmed'
      ? `confirmed by ${report.found.join(', ')}`
      : `not confirmed; looked for ${report.looked.join(', ')}`;
    io.out(`  ${report.profile}: ${detail}`);
  }

  if (plan.notes.length > 0) {
    io.out('');
    for (const note of plan.notes) io.out(`Note: ${note}`);
  }

  /*
   * The inventory is printed before any blocker, because a person deciding how to
   * unblock an adoption usually needs to see what is actually in the repository. It
   * is printed with the paths behind every line, so nothing here has to be taken on
   * trust, and with the bounds, so nothing here can be read as more than it is.
   */
  io.out('');
  io.out('Project inventory');
  io.out(`  Build roots searched: ${plan.inventory.scopes.join(', ')}`);
  if (plan.inventory.truncated) {
    io.out('  More build roots exist than were searched; the rest were not looked at.');
  }
  io.out('');
  for (const area of plan.inventory.areas) {
    if (area.status === 'unknown') {
      io.out(`  ${area.title.padEnd(26)}unknown`);
      // What was looked for, so an `unknown` can be judged rather than trusted. It
      // is a long list by design, so it is wrapped rather than run off the terminal.
      for (const line of wrap(`looked for: ${area.looked.join(', ') || 'nothing'}`, 68)) {
        io.out(`    ${line}`);
      }
      continue;
    }
    io.out(`  ${area.title.padEnd(26)}${area.findings.length} finding(s)`);
    for (const finding of area.findings) {
      io.out(`    ${finding.summary}`);
      for (const line of wrap(finding.paths.join(', '), 66)) io.out(`      ${line}`);
    }
  }
  io.out('');
  io.out('  Bounds');
  for (const bound of plan.inventory.bounds) {
    const [first, ...rest] = wrap(bound, 72);
    io.out(`    - ${first ?? ''}`);
    for (const line of rest) io.out(`      ${line}`);
  }

  if (plan.blockers.length > 0) {
    io.out('');
    io.out('Cannot propose an adoption:');
    for (const blocker of plan.blockers) io.out(`  - ${blocker}`);
    return EXIT.failure;
  }

  const creating = plan.files.filter(file => file.status === 'create');
  const keeping = plan.files.filter(file => file.status !== 'create');

  io.out('');
  io.out('Files');
  for (const file of creating) {
    io.out(`  create  ${file.path.padEnd(38)}${file.note ?? ''}`);
  }
  if (keeping.length > 0) {
    io.out('');
    io.out('Preserved');
    for (const file of keeping) {
      io.out(`  keep    ${file.path.padEnd(38)}${file.note ?? ''}`);
    }
  }

  if (!write) {
    io.out('');
    io.out(`Nothing was written. Re-run with \`${self} init --write\` to create the files listed above.`);
    io.out('Existing files are never replaced, whatever the flag says.');
    return EXIT.ok;
  }

  const applied = await applyInit(plan);
  io.out('');
  io.out('Result');
  for (const result of applied.written) {
    io.out(`  ${result.outcome.padEnd(16)}${result.path}${result.code ? `  (${result.code})` : ''}`);
  }
  if (applied.written.some(result => result.outcome === 'failed')) return EXIT.failure;

  const declaration = join(plan.root, '.ax', 'project.yaml');
  io.out('');
  io.out(`Next: ${self} doctor ${declaration}`);
  io.out(`      ${self} validate ${declaration}`);
  return EXIT.ok;
}
