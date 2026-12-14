import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import {
  AlertComponent,
  BadgeComponent,
  ButtonComponent,
  DialogService,
  EmptyStateComponent,
  IconComponent,
  SkeletonComponent,
  SnackbarService,
  TooltipDirective,
} from '@shyland-dev/ui';
import { MCP_SCOPES, type ConnectedApp, type ConnectedApps } from '@tramaki/shared';

export type AgentClient = 'claude-code' | 'chatgpt' | 'cursor' | 'kiro';

interface ClientGuide {
  id: AgentClient;
  label: string;
  steps: string[];
  /** Comando ou trecho de configuração para copiar. */
  snippet?: (url: string) => string;
}

const mcpJson = (url: string) => JSON.stringify({ mcpServers: { tramaki: { url } } }, null, 2);

export const CLIENT_GUIDES: ClientGuide[] = [
  {
    id: 'claude-code',
    label: 'Claude Code',
    steps: [
      'Rode o comando abaixo no terminal.',
      'No Claude Code, abra /mcp, escolha "tramaki" e faça login no navegador.',
    ],
    snippet: (url) => `claude mcp add --transport http tramaki ${url}`,
  },
  {
    id: 'chatgpt',
    label: 'ChatGPT',
    steps: [
      'Em Configurações → Apps e conectores, ative o modo de desenvolvedor (Avançado).',
      'Crie um conector com a URL do MCP e autenticação OAuth.',
      'Ao conectar, o ChatGPT abre o login do Tramaki para você autorizar.',
    ],
  },
  {
    id: 'cursor',
    label: 'Cursor',
    steps: [
      'Adicione o trecho abaixo em ~/.cursor/mcp.json (ou .cursor/mcp.json no projeto).',
      'Em Settings → MCP, clique em "Connect" no tramaki e faça login no navegador.',
    ],
    snippet: mcpJson,
  },
  {
    id: 'kiro',
    label: 'Kiro',
    steps: [
      'Adicione o trecho abaixo em ~/.kiro/settings/mcp.json (ou .kiro/settings/mcp.json no projeto).',
      'O Kiro abre o login do Tramaki no navegador na primeira conexão.',
    ],
    snippet: mcpJson,
  },
];

const SCOPE_LABELS: Record<string, string> = {
  'wiki:read': 'Ler',
  'wiki:draft': 'Escrever rascunhos',
  'promotion:request': 'Enviar para aprovação',
};

/**
 * Aba "Agentes": URL do MCP, passo a passo por cliente e os apps que a pessoa autorizou (com
 * revogação). Os apps são da pessoa, não do workspace: valem para todos os workspaces dela.
 */
@Component({
  selector: 'app-connect-agents',
  imports: [
    AlertComponent,
    BadgeComponent,
    ButtonComponent,
    EmptyStateComponent,
    IconComponent,
    SkeletonComponent,
    TooltipDirective,
  ],
  templateUrl: './connect-agents.html',
  styleUrl: './connect-agents.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ConnectAgents {
  private readonly snackbar = inject(SnackbarService);
  private readonly dialogs = inject(DialogService);

  protected readonly guides = CLIENT_GUIDES;
  protected readonly data = signal<ConnectedApps | null>(null);
  protected readonly error = signal<string | null>(null);
  protected readonly selected = signal<AgentClient>('claude-code');
  protected readonly guide = computed(
    () => this.guides.find((guide) => guide.id === this.selected()) ?? this.guides[0]!,
  );

  constructor() {
    void this.load();
  }

  protected scopeLabel(scope: string): string {
    return SCOPE_LABELS[scope] ?? scope;
  }

  protected scopeHint(scope: string): string {
    return (MCP_SCOPES as Record<string, string>)[scope] ?? scope;
  }

  /** Só os scopes do Tramaki (os do OIDC, como openid, não dizem nada para a pessoa). */
  protected wikiScopes(app: ConnectedApp): string[] {
    return app.scopes.filter((scope) => scope in MCP_SCOPES);
  }

  protected connectedAt(app: ConnectedApp): string {
    return new Date(app.connectedAt).toLocaleDateString('pt-BR');
  }

  protected async copy(text: string, what: string): Promise<void> {
    try {
      await navigator.clipboard.writeText(text);
      this.snackbar.show(`${what} copiado`, { intent: 'success' });
    } catch {
      this.snackbar.show('Não foi possível copiar. Selecione o texto e copie manualmente.', {
        intent: 'warning',
      });
    }
  }

  protected async revoke(app: ConnectedApp): Promise<void> {
    const confirmed = await this.dialogs.confirm({
      title: `Desconectar ${app.name}?`,
      message:
        'O app perde o acesso na hora, em todos os seus workspaces. Para usar de novo, conecte e autorize outra vez.',
      confirmLabel: 'Desconectar',
      cancelLabel: 'Cancelar',
      intent: 'danger',
    });
    if (!confirmed) return;
    const response = await fetch(
      `/api/me/agents?${new URLSearchParams({ clientId: app.clientId })}`,
      { method: 'DELETE' },
    );
    if (response.ok || response.status === 404) {
      this.snackbar.show(`${app.name} desconectado`, { intent: 'success' });
    } else {
      this.snackbar.show('Não foi possível desconectar agora. Tente de novo.', {
        intent: 'danger',
      });
    }
    await this.load();
  }

  private async load(): Promise<void> {
    try {
      const response = await fetch('/api/me/agents');
      if (!response.ok) throw new Error();
      this.data.set((await response.json()) as ConnectedApps);
      this.error.set(null);
    } catch {
      this.error.set('Não foi possível carregar os agentes agora. Tente de novo.');
    }
  }
}
