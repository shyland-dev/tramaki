import { Injectable, inject, signal } from '@angular/core';
import { DialogService, SnackbarService } from '@shyland-dev/ui';
import type { ConnectedApp, ConnectedApps } from '@tramaki/shared';
import { currentMessages } from '../i18n/i18n';

/**
 * Apps de IA que a pessoa autorizou (OAuth do MCP), com a revogação. Usado na aba Integrações e em
 * Configurações (#160). Os apps são da pessoa, não do workspace.
 */
@Injectable({ providedIn: 'root' })
export class ConnectedAppsStore {
  private readonly snackbar = inject(SnackbarService);
  private readonly dialogs = inject(DialogService);

  readonly data = signal<ConnectedApps | null>(null);
  readonly error = signal<string | null>(null);

  async load(): Promise<void> {
    try {
      const response = await fetch('/api/me/agents');
      if (!response.ok) throw new Error();
      this.data.set((await response.json()) as ConnectedApps);
      this.error.set(null);
    } catch {
      this.error.set(currentMessages().agents.loadFailed);
    }
  }

  async revoke(app: ConnectedApp): Promise<void> {
    const t = currentMessages();
    const confirmed = await this.dialogs.confirm({
      title: t.agents.revokeTitle(app.name),
      message: t.agents.revokeMessage,
      confirmLabel: t.agents.disconnect,
      cancelLabel: t.common.cancel,
      intent: 'danger',
    });
    if (!confirmed) return;
    const response = await fetch(
      `/api/me/agents?${new URLSearchParams({ clientId: app.clientId })}`,
      { method: 'DELETE' },
    );
    if (response.ok || response.status === 404) {
      this.snackbar.show(t.agents.revoked(app.name), { intent: 'success' });
    } else {
      this.snackbar.show(t.agents.revokeFailed, {
        intent: 'danger',
      });
    }
    await this.load();
  }
}
