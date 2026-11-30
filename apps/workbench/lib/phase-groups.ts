/**
 * Working phases shown to a person, over the lifecycle's twelve states.
 *
 * A task's record still stores the exact lifecycle state, and only the lifecycle
 * decides which moves are allowed. This grouping is presentation: it lets the task
 * page show seven steps a person recognises instead of twelve equal chips. A test
 * asserts that every lifecycle state belongs to exactly one group, in order.
 *
 * Pure data with no imports, so client components can use it.
 */
export interface PhaseGroup {
  id: string;
  title: string;
  states: readonly string[];
}

export const PHASE_GROUPS: readonly PhaseGroup[] = [
  { id: 'define', title: 'Define', states: ['requirement', 'load-context'] },
  { id: 'investigate', title: 'Investigate', states: ['investigate'] },
  { id: 'plan', title: 'Plan', states: ['plan'] },
  { id: 'implement', title: 'Implement', states: ['implement'] },
  { id: 'verify', title: 'Verify', states: ['verify'] },
  { id: 'review', title: 'Review', states: ['review', 'evaluate', 'human-approval'] },
  { id: 'deliver', title: 'Deliver', states: ['pull-request', 'handoff', 'feedback'] },
];

export function groupIndexOf(state: string): number {
  return PHASE_GROUPS.findIndex(group => group.states.includes(state));
}

export function groupOf(state: string): PhaseGroup | undefined {
  return PHASE_GROUPS[groupIndexOf(state)];
}
