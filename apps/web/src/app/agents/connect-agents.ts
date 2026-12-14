import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import {
  AlertComponent,
  BadgeComponent,
  ButtonComponent,
  EmptyStateComponent,
  IconComponent,
  SkeletonComponent,
  SnackbarService,
  TooltipDirective,
} from '@shyland-dev/ui';
import { MCP_SCOPES, type ConnectedApp } from '@tramaki/shared';
import { ConnectedAppsStore } from './connected-apps';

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
 * Agentes de IA, dentro da aba "Integrações" (ADR 0019): URL do MCP, passo a passo por cliente e os apps que a pessoa autorizou (com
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

  protected readonly guides = CLIENT_GUIDES;
  private readonly apps = inject(ConnectedAppsStore);
  protected readonly data = this.apps.data;
  protected readonly error = this.apps.error;
  protected readonly selected = signal<AgentClient>('claude-code');
  protected readonly guide = computed(
    () => this.guides.find((guide) => guide.id === this.selected()) ?? this.guides[0]!,
  );

  constructor() {
    void this.apps.load();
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

  protected revoke(app: ConnectedApp): Promise<void> {
    return this.apps.revoke(app);
  }
}
