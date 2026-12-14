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
import type { IntegrationResult, IntegrationStatus } from '@tramaki/shared';
import { ConnectAgents } from '../agents/connect-agents';
import { CurrentWorkspace } from '../workspaces/current-workspace';
import { WikiService } from '../workspaces/wiki.service';

/** Mensagem da volta da instalação no GitHub (`?github=...`). */
const RESULT_MESSAGES: Record<IntegrationResult, { text: string; ok: boolean }> = {
  connected: { text: 'GitHub conectado ao workspace.', ok: true },
  denied: {
    text: 'Não deu para conectar: sua conta do GitHub não tem acesso a essa instalação, ou você não administra este workspace.',
    ok: false,
  },
  expired: { text: 'O pedido de conexão expirou. Tente de novo.', ok: false },
  failed: { text: 'O GitHub não devolveu a instalação. Tente de novo.', ok: false },
};

/**
 * Aba "Integrações" (ADR 0019): provedores externos do workspace (hoje o GitHub) e, abaixo, a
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

  protected readonly github = signal<IntegrationStatus | null>(null);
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

  protected async connect(): Promise<void> {
    const id = this.current.detail()?.id;
    if (!id) return;
    this.busy.set(true);
    const result = await this.wiki.startGitHubInstall(id);
    if (result.error !== undefined) {
      this.busy.set(false);
      this.snackbar.show(result.error, { intent: 'danger' });
      return;
    }
    // A instalação acontece no GitHub; a volta cai de novo nesta aba.
    window.location.assign(result.data.url);
  }

  protected async disconnect(): Promise<void> {
    const id = this.current.detail()?.id;
    if (!id) return;
    const confirmed = await this.dialogs.confirm({
      title: 'Desconectar o GitHub?',
      message:
        'Os links de issues e PRs voltam a ser links simples. O app continua instalado no GitHub: para remover, desinstale por lá.',
      confirmLabel: 'Desconectar',
      cancelLabel: 'Cancelar',
      intent: 'danger',
    });
    if (!confirmed) return;
    this.busy.set(true);
    const result = await this.wiki.disconnectGitHub(id);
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
    this.github.set(result.data.find((item) => item.provider === 'github') ?? null);
  }

  /** Mostra o resultado da volta do GitHub e limpa a query, para não repetir ao recarregar. */
  private showResult(): void {
    const value = this.route.snapshot.queryParamMap.get('github') as IntegrationResult | null;
    const message = value ? RESULT_MESSAGES[value] : undefined;
    if (!message) return;
    this.snackbar.show(message.text, { intent: message.ok ? 'success' : 'danger' });
    void this.router.navigate([], {
      relativeTo: this.route,
      queryParams: { github: null },
      replaceUrl: true,
    });
  }
}
