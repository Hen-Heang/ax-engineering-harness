import { phaseTitle } from '@ax-harness/core';
import type { ProviderStatus, TemplateSummary } from '@/lib/client/types';
import { sessions, store } from './context';
import { detectClaude } from './providers/claude-code';

/** Template list for pickers: no source text, which the pages do not need. */
export async function templateSummaries(): Promise<TemplateSummary[]> {
  const { templates } = await store().listTemplates();
  return templates.map(({ id, title, phase, skill, builtIn, description, hash, variables }) => ({ id, title, phase, phaseTitle: phaseTitle(phase), skill, builtIn, description, hash, variables: [...variables] }));
}

/** What is installed, whether it is switched on, and what is running, all as observed now. */
export async function providerStatus(): Promise<ProviderStatus> {
  const [claude, settings] = await Promise.all([detectClaude(), store().getSettings()]);
  return {
    claudeCode: claude.available
      ? { available: true, enabled: settings.claudeCode.enabled, version: claude.version }
      : { available: false, enabled: settings.claudeCode.enabled, reason: claude.reason },
    running: sessions().running(),
  };
}
