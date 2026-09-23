import { capabilityEnforcement, capabilityMatrix } from '@ax-harness/core';
import { EXIT, type ExitCode, type Io } from '../io.js';

const EXECUTABLE: Record<string, string> = {
  yes: 'yes',
  'requires-approval': 'with approval',
  denied: 'DENIED',
  no: 'no',
};

export function policy(io: Io): ExitCode {
  io.out('Capability matrix declared in harness/policies/default/policy.json.');
  io.out('A row is enforced only where an AX command checks it before acting; "declared"');
  io.out('rows are statements nothing checks yet, and are not a boundary. Nothing here');
  io.out('constrains a tool used outside AX: git or gh typed into a shell is unaffected.');
  io.out('');
  const agents = new Map(capabilityMatrix().map(row => [row.capability.id, row.agents]));
  io.out(`${'capability'.padEnd(21)}${'risk'.padEnd(8)}${'tool'.padEnd(10)}${'enforced by'.padEnd(22)}${'executable'.padEnd(15)}roles`);
  for (const { capability, enforcedBy, executable } of capabilityEnforcement()) {
    const roles = capability.deniedToAllAgents
      ? 'denied to every agent'
      : (agents.get(capability.id) ?? []).join(', ') || 'no agent';
    const approval = capability.humanApproval ? ' (human approval required)' : '';
    const by = enforcedBy.length > 0 ? enforcedBy.map(path => path.replace(/^ax /, '')).join(', ') : 'declared';
    io.out(`${capability.id.padEnd(21)}${capability.risk.padEnd(8)}${capability.tool.padEnd(10)}${by.padEnd(22)}${(EXECUTABLE[executable] ?? executable).padEnd(15)}${roles}${approval}`);
  }
  return EXIT.ok;
}
