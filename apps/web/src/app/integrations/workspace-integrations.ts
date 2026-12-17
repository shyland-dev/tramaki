import { ChangeDetectionStrategy, Component, effect, inject, signal } from '@angular/core';
import { ActivatedRoute, Router } from '@angular/router';
import {
  AlertComponent,
  BadgeComponent,
  ButtonComponent,
  DialogService,
  IconComponent,
  SkeletonComponent,
  SnackbarService,
} from '@shyland-dev/ui';
import {
  INTEGRATION_LABELS,
  INTEGRATION_PROVIDERS,
  type IntegrationProvider,
  type IntegrationResult,
  type IntegrationStatus,
} from '@tramaki/shared';
import { ConnectAgents } from '../agents/connect-agents';
import { CurrentWorkspace } from '../workspaces/current-workspace';
import { WikiService } from '../workspaces/wiki.service';
import { I18n } from '../i18n/i18n';
import { GitPublish } from './git-publish';
import { Webhooks } from './webhooks';

/** Ícone de cada provedor (os textos ficam no dicionário, em `integrations.providers`). */
const ICONS: Record<IntegrationProvider, string> = {
  github: 'github',
  gitlab: 'gitlab',
  jira: 'kanban',
  bitbucket: 'git',
};

/**
 * Aba "Integrações" (ADR 0019): provedores externos do workspace (GitHub, GitLab, Jira e Bitbucket) e, abaixo, a
 * conexão de agentes de IA, que antes era a aba Agentes.
 */
@Component({
  selector: 'app-workspace-integrations',
  imports: [
    AlertComponent,
    BadgeComponent,
    ButtonComponent,
    ConnectAgents,
    GitPublish,
    Webhooks,
    IconComponent,
    SkeletonComponent,
  ],
  templateUrl: './workspace-integrations.html',
  styleUrl: './workspace-integrations.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class WorkspaceIntegrations {
  protected readonly i18n = inject(I18n);
  protected readonly current = inject(CurrentWorkspace);
  private readonly wiki = inject(WikiService);
  private readonly snackbar = inject(SnackbarService);
  private readonly dialogs = inject(DialogService);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);

  protected readonly providers = signal<IntegrationStatus[] | null>(null);
  protected readonly icons = ICONS;
  protected readonly labels = INTEGRATION_LABELS;
  protected readonly error = signal<string | null>(null);
  protected readonly busy = signal(false);

  constructor() {
    effect(() => {
      const id = this.current.detail()?.id;
      this.current.changes.workspace(); // SSE (#162): outra pessoa conectou ou desconectou
      if (id) void this.load(id);
    });
    this.showResult();
  }

  protected date(iso: string): string {
    return this.i18n.date(iso);
  }

  protected async connect(provider: IntegrationProvider): Promise<void> {
    const id = this.current.detail()?.id;
    if (!id) return;
    this.busy.set(true);
    const result = await this.wiki.startIntegration(id, provider);
    if (result.error !== undefined) {
      this.busy.set(false);
      this.snackbar.show(result.error, { intent: 'danger' });
      return;
    }
    // A autorização acontece no provedor; a volta cai de novo nesta aba.
    window.location.assign(result.data.url);
  }

  protected async disconnect(provider: IntegrationProvider): Promise<void> {
    const id = this.current.detail()?.id;
    if (!id) return;
    const t = this.i18n.t();
    const confirmed = await this.dialogs.confirm({
      title: t.integrations.disconnectTitle(INTEGRATION_LABELS[provider]),
      message: t.integrations.providers[provider].disconnect,
      confirmLabel: t.integrations.disconnect,
      cancelLabel: t.common.cancel,
      intent: 'danger',
    });
    if (!confirmed) return;
    this.busy.set(true);
    const result = await this.wiki.disconnectIntegration(id, provider);
    this.busy.set(false);
    if (result.error !== undefined) this.snackbar.show(result.error, { intent: 'danger' });
    await this.load(id);
  }

  private async load(workspaceId: string): Promise<void> {
    const result = await this.wiki.integrations(workspaceId);
    if (result.error !== undefined) {
      this.error.set(result.error);
      return;
    }
    this.error.set(null);
    this.providers.set(result.data);
  }

  /** Mostra o resultado da volta do provedor e limpa a query, para não repetir ao recarregar. */
  private showResult(): void {
    const query = this.route.snapshot.queryParamMap;
    for (const provider of INTEGRATION_PROVIDERS) {
      const value = query.get(provider) as IntegrationResult | null;
      const message = value ? this.resultMessage(provider, value) : undefined;
      if (!message) continue;
      this.snackbar.show(message.text, { intent: message.ok ? 'success' : 'danger' });
      void this.router.navigate([], {
        relativeTo: this.route,
        queryParams: { [provider]: null },
        replaceUrl: true,
      });
      return;
    }
  }

  /** Mensagem da volta da conexão (`?github=...`, `?jira=...`). */
  private resultMessage(
    provider: IntegrationProvider,
    result: IntegrationResult,
  ): { text: string; ok: boolean } | undefined {
    const t = this.i18n.t().integrations;
    const label = INTEGRATION_LABELS[provider];
    const messages: Record<IntegrationResult, { text: string; ok: boolean }> = {
      connected: { text: t.resultConnected(label), ok: true },
      denied: { text: t.providers[provider].denied, ok: false },
      expired: { text: t.resultExpired, ok: false },
      failed: { text: t.resultFailed(label), ok: false },
    };
    return messages[result];
  }
}
