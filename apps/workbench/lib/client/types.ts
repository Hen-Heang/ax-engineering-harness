import type { SessionEvent, SessionRecord } from '@ax-harness/core';

/*
 * Shapes the pages pass to client components and the API returns. Kept here, free of
 * server imports, so a client component never reaches into lib/server.
 */

export interface TemplateSummary {
  id: string;
  title: string;
  /** A lifecycle state, or ANY_PHASE for a template that suits any work. */
  phase: string;
  /** The phase's display name, from the server: client code never imports core. */
  phaseTitle: string;
  skill: string | null;
  builtIn: boolean;
  description: string;
  /** SHA-256 of the template source: its version. A session records the one it used. */
  hash: string;
  /** The variables the template fills, in the order it uses them. */
  variables: string[];
  /** Its `{{input.*}}` blanks, without the prefix: what the person types when using it. */
  inputs: string[];
  tags: string[];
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
