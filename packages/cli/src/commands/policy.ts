import { capabilityMatrix, EXECUTION_CAPABILITY } from '@ax-harness/core';
import { EXIT, type ExitCode, type Io } from '../io.js';

export function policy(io: Io): ExitCode {
  io.out('Capability matrix declared in harness/policies/default/policy.json.');
  io.out(`Only ${EXECUTION_CAPABILITY} is enforced, and only where an agent actor asks the`);
  io.out('quality executor to run gates. Every other row is a declaration nothing yet checks.');
  io.out('');
  io.out(`${'capability'.padEnd(21)}${'risk'.padEnd(8)}${'tool'.padEnd(10)}roles`);
  for (const { capability, agents } of capabilityMatrix()) {
    const roles = capability.deniedToAllAgents
      ? 'denied to every agent'
      : agents.join(', ') || 'no agent';
    const approval = capability.humanApproval ? ' (human approval required)' : '';
    io.out(`${capability.id.padEnd(21)}${capability.risk.padEnd(8)}${capability.tool.padEnd(10)}${roles}${approval}`);
  }
  return EXIT.ok;
}
