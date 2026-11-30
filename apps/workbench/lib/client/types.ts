import type { SessionEvent, SessionRecord } from '@ax-harness/core';

/*
 * Shapes the pages pass to client components and the API returns. Kept here, free of
 * server imports, so a client component never reaches into lib/server.
 */

export interface TemplateSummary {
  id: string;
  title: string;
  phase: string;
  skill: string | null;
  builtIn: boolean;
  description: string;
}

export interface ProviderStatus {
  claudeCode: { available: boolean; enabled: boolean; version?: string; reason?: string };
  running: string | null;
}

export interface TurnHistory {
  turn: number;
  events: SessionEvent[];
  note: string | null;
}

export interface SessionDetail {
  session: SessionRecord;
  history: TurnHistory[];
  live: boolean;
}

export interface RenderedTemplate {
  text: string;
  missing: string[];
  empty: string[];
  template: { id: string; hash: string };
}
