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
  SegmentedComponent,
  SegmentedItemComponent,
} from '@shyland-dev/ui';
import { MCP_SCOPES, SCOPE_DESCRIPTIONS_BY_LOCALE, type ConnectedApp } from '@tramaki/shared';
import { ConnectedAppsStore } from './connected-apps';
import { I18n } from '../i18n/i18n';

export type AgentClient = 'claude-code' | 'chatgpt' | 'cursor' | 'kiro';

interface ClientGuide {
  id: AgentClient;
  label: string;
  /** Comando ou trecho de configuração para copiar. */
  snippet?: (url: string) => string;
}

const mcpJson = (url: string) => JSON.stringify({ mcpServers: { tramaki: { url } } }, null, 2);

/** Apps com passo a passo; os passos ficam no dicionário (`agents.steps`). */
export const CLIENT_GUIDES: ClientGuide[] = [
  {
    id: 'claude-code',
    label: 'Claude Code',
    snippet: (url) => `claude mcp add --transport http tramaki ${url}`,
  },
  {
    id: 'chatgpt',
    label: 'ChatGPT',
  },
  {
    id: 'cursor',
    label: 'Cursor',
    snippet: mcpJson,
  },
  {
    id: 'kiro',
    label: 'Kiro',
    snippet: mcpJson,
  },
];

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
    SegmentedComponent,
    SegmentedItemComponent,
  ],
  templateUrl: './connect-agents.html',
  styleUrl: './connect-agents.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ConnectAgents {
  protected readonly i18n = inject(I18n);
  private readonly snackbar = inject(SnackbarService);

  protected readonly guides = CLIENT_GUIDES;
  private readonly apps = inject(ConnectedAppsStore);
  protected readonly data = this.apps.data;
  protected readonly error = this.apps.error;
  protected readonly selected = signal<AgentClient>('claude-code');
  protected readonly guide = computed(() => {
    const guide = this.guides.find((item) => item.id === this.selected()) ?? this.guides[0]!;
    return { ...guide, steps: this.i18n.t().agents.steps[guide.id] };
  });

  constructor() {
    void this.apps.load();
  }

  protected scopeLabel(scope: string): string {
    return this.i18n.t().agents.scopes[scope] ?? scope;
  }

  protected scopeHint(scope: string): string {
    return (
      (SCOPE_DESCRIPTIONS_BY_LOCALE[this.i18n.locale()] as Record<string, string>)[scope] ?? scope
    );
  }

  /** Só os scopes do Tramaki (os do OIDC, como openid, não dizem nada para a pessoa). */
  protected wikiScopes(app: ConnectedApp): string[] {
    return app.scopes.filter((scope) => scope in MCP_SCOPES);
  }

  protected connectedAt(app: ConnectedApp): string {
    return this.i18n.date(app.connectedAt);
  }

  protected async copy(text: string, what: string): Promise<void> {
    try {
      await navigator.clipboard.writeText(text);
      this.snackbar.show(this.i18n.t().agents.copied(what), { intent: 'success' });
    } catch {
      this.snackbar.show(this.i18n.t().agents.copyFailed, {
        intent: 'warning',
      });
    }
  }

  protected revoke(app: ConnectedApp): Promise<void> {
    return this.apps.revoke(app);
  }
}
