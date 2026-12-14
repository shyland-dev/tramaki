import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { AlertComponent, ButtonComponent, IconComponent } from '@shyland-dev/ui';
import { SCOPE_DESCRIPTIONS_BY_LOCALE } from '@tramaki/shared';
import { AuthFrame } from './auth-frame';
import { AuthService } from './auth.service';
import { pageNavigation } from './leave';
import { I18n } from '../i18n/i18n';

interface PublicClient {
  client_name?: string;
  client_uri?: string;
}

interface ScopeLine {
  scope: string;
  label: string;
}

/**
 * Consentimento do OAuth: um agente de IA (cliente MCP) pede acesso em nome da pessoa.
 * O server manda para cá com a query assinada; aprovar ou recusar devolve o fluxo ao agente.
 */
@Component({
  selector: 'app-consent',
  imports: [AuthFrame, AlertComponent, ButtonComponent, IconComponent],
  templateUrl: './consent.html',
  styleUrls: ['./auth-page.css', './consent.css'],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class Consent {
  protected readonly i18n = inject(I18n);
  protected readonly user = inject(AuthService).user;

  /** Query do authorize, assinada pelo server; volta inteira no POST do consentimento. */
  private readonly rawQuery = location.search.slice(1);
  private readonly query = new URLSearchParams(this.rawQuery);
  private readonly clientId = this.query.get('client_id');

  protected readonly client = signal<PublicClient | null>(null);
  protected readonly submitting = signal<'accept' | 'deny' | null>(null);
  protected readonly error = signal<string | null>(null);

  constructor() {
    void this.loadClient();
  }

  protected clientName(): string {
    return this.client()?.client_name || this.clientHost() || this.i18n.t().consent.someAgent;
  }

  /** Domínio do client_id (no CIMD, a URL do documento do agente). */
  protected clientHost(): string | null {
    const id = this.client()?.client_uri ?? this.clientId;
    try {
      return id ? new URL(id).host : null;
    } catch {
      return null;
    }
  }

  protected scopes(): ScopeLine[] {
    const labels: Record<string, string> = SCOPE_DESCRIPTIONS_BY_LOCALE[this.i18n.locale()];
    return (this.query.get('scope') ?? '')
      .split(' ')
      .filter(Boolean)
      .map((scope) => ({ scope, label: labels[scope] ?? scope }));
  }

  protected async decide(accept: boolean): Promise<void> {
    this.submitting.set(accept ? 'accept' : 'deny');
    this.error.set(null);
    try {
      const response = await fetch('/api/auth/oauth2/consent', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ accept, oauth_query: this.rawQuery }),
      });
      const body = (await response.json()) as { url?: string };
      if (!response.ok || !body.url) throw new Error();
      // Volta para o agente (redirect_uri), com o code ou com access_denied.
      pageNavigation.assign(body.url);
    } catch {
      this.submitting.set(null);
      this.error.set(this.i18n.t().consent.failed);
    }
  }

  private async loadClient(): Promise<void> {
    const clientId = this.clientId;
    if (!clientId) return;
    const response = await fetch(
      `/api/auth/oauth2/public-client?client_id=${encodeURIComponent(clientId)}`,
    ).catch(() => null);
    if (response?.ok) this.client.set((await response.json()) as PublicClient);
  }
}
