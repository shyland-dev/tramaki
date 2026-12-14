/**
 * Integrações do workspace (ADR 0019). Hoje só o GitHub (app por workspace); Jira e Bitbucket
 * entram depois no mesmo molde.
 */
export const INTEGRATION_PROVIDERS = ['github'] as const;
export type IntegrationProvider = (typeof INTEGRATION_PROVIDERS)[number];

export const INTEGRATION_LABELS: Record<IntegrationProvider, string> = { github: 'GitHub' };

export interface IntegrationStatus {
  provider: IntegrationProvider;
  /** O servidor tem o app configurado (no self-host, só com as variáveis do app). */
  available: boolean;
  connection: { account: string; connectedAt: string; connectedBy: string | null } | null;
}

/** Resultado da volta da instalação, na query da aba Integrações (`?github=...`). */
export const INTEGRATION_RESULTS = ['connected', 'denied', 'expired', 'failed'] as const;
export type IntegrationResult = (typeof INTEGRATION_RESULTS)[number];
