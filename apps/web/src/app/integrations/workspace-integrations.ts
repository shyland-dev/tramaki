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

/** Textos de cada provedor na aba. */
interface ProviderCopy {
  icon: string;
  /** Rótulo da conta ligada: a conta do GitHub ou o site do Jira. */
  accountLabel: string;
  connected: string;
  idle: string;
  unavailable: string;
  disconnect: string;
  denied: string;
}

const COPY: Record<IntegrationProvider, ProviderCopy> = {
  github: {
    icon: 'github',
    accountLabel: 'Conta',
    connected:
      'Quem lê as páginas vê o título e o estado das issues e PRs dos repositórios que o app pode acessar, inclusive privados.',
    idle: 'Instale o app do Tramaki no GitHub e escolha os repositórios. Ele só lê issues, PRs e dados básicos dos repositórios.',
    unavailable:
      'Este servidor não tem o GitHub App configurado. No self-host, veja o passo a passo em docs/self-host.md.',
    disconnect:
      'Os links de issues e PRs voltam a ser links simples. O app continua instalado no GitHub: para remover, desinstale por lá.',
    denied:
      'Não deu para conectar: sua conta do GitHub não tem acesso a essa instalação, ou você não administra este workspace.',
  },
  jira: {
    icon: 'kanban',
    accountLabel: 'Site',
    connected:
      'Quem lê as páginas vê o resumo, o status e o responsável das issues que a conta conectada enxerga neste site, inclusive de projetos restritos.',
    idle: 'Autorize com a sua conta da Atlassian e escolha o site. O Tramaki só lê issues, com o acesso dessa conta.',
    unavailable:
      'Este servidor não tem o app do Jira configurado. No self-host, veja o passo a passo em docs/self-host.md.',
    disconnect:
      'Os links de issues do Jira voltam a ser links simples. Para revogar o acesso de vez, remova o app em "Apps conectados" na sua conta da Atlassian.',
    denied:
      'Não deu para conectar: a autorização foi negada na Atlassian, ou você não administra este workspace.',
  },
  bitbucket: {
    icon: 'git',
    accountLabel: 'Conta',
    connected:
      'Quem lê as páginas vê o título, o estado e o autor dos PRs dos repositórios que a conta conectada enxerga, inclusive privados.',
    idle: 'Autorize com a sua conta do Bitbucket. O Tramaki só lê pull requests, com o acesso dessa conta.',
    unavailable:
      'Este servidor não tem o app do Bitbucket configurado. No self-host, veja o passo a passo em docs/self-host.md.',
    disconnect:
      'Os links de PRs do Bitbucket voltam a ser links simples. Para revogar o acesso de vez, remova o app em "Configurações pessoais → Apps autorizados" no Bitbucket.',
    denied:
      'Não deu para conectar: a autorização foi negada no Bitbucket, ou você não administra este workspace.',
  },
};

/** Mensagem da volta da conexão (`?github=...`, `?jira=...`). */
function resultMessage(
  provider: IntegrationProvider,
  result: IntegrationResult,
): { text: string; ok: boolean } | undefined {
  const label = INTEGRATION_LABELS[provider];
  const messages: Record<IntegrationResult, { text: string; ok: boolean }> = {
    connected: { text: `${label} conectado ao workspace.`, ok: true },
    denied: { text: COPY[provider].denied, ok: false },
    expired: { text: 'O pedido de conexão expirou. Tente de novo.', ok: false },
    failed: { text: `O ${label} não completou a conexão. Tente de novo.`, ok: false },
  };
  return messages[result];
}

/**
 * Aba "Integrações" (ADR 0019): provedores externos do workspace (GitHub, Jira e Bitbucket) e, abaixo, a
 * conexão de agentes de IA, que antes era a aba Agentes.
 */
@Component({
  selector: 'app-workspace-integrations',
  imports: [
    AlertComponent,
    BadgeComponent,
    ButtonComponent,
    ConnectAgents,
    IconComponent,
    SkeletonComponent,
  ],
  templateUrl: './workspace-integrations.html',
  styleUrl: './workspace-integrations.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class WorkspaceIntegrations {
  protected readonly current = inject(CurrentWorkspace);
  private readonly wiki = inject(WikiService);
  private readonly snackbar = inject(SnackbarService);
  private readonly dialogs = inject(DialogService);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);

  protected readonly providers = signal<IntegrationStatus[] | null>(null);
  protected readonly copy = COPY;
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
    return new Date(iso).toLocaleDateString('pt-BR');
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
    const confirmed = await this.dialogs.confirm({
      title: `Desconectar o ${INTEGRATION_LABELS[provider]}?`,
      message: COPY[provider].disconnect,
      confirmLabel: 'Desconectar',
      cancelLabel: 'Cancelar',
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
      const message = value ? resultMessage(provider, value) : undefined;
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
}
