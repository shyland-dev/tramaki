import { Injectable, inject, signal } from '@angular/core';
import type { AppNotification, NotificationList } from '@tramaki/shared';
import { genericError } from '../auth/auth-errors';
import { openLiveChannel } from '../live/live-channel';
import { WikiService } from '../workspaces/wiki.service';
import { WorkspaceService, type Result } from '../workspaces/workspace.service';

/**
 * Notificações da pessoa logada (ADR 0028): a lista vem da API e `/api/me/events` só avisa
 * que mudou. Ligado pelo shell das telas logadas.
 */
@Injectable({ providedIn: 'root' })
export class NotificationsService {
  private readonly workspaces = inject(WorkspaceService);
  private readonly wiki = inject(WikiService);

  readonly items = signal<AppNotification[] | null>(null);
  readonly unread = signal(0);
  readonly error = signal<string | null>(null);
  /** Sobe a cada aviso ao vivo: a lista de workspaces da Home recarrega junto. */
  readonly changes = signal(0);

  /** Carrega a lista e escuta os avisos ao vivo. Devolve a função que fecha. */
  listen(): () => void {
    void this.load();
    const reload = () => {
      this.changes.update((n) => n + 1);
      void this.load();
    };
    return openLiveChannel({
      url: '/api/me/events',
      event: 'notification',
      onChange: reload,
      onResync: reload,
    });
  }

  async load(): Promise<void> {
    try {
      const response = await fetch('/api/me/notifications');
      if (!response.ok) throw new Error(String(response.status));
      const list = (await response.json()) as NotificationList;
      this.items.set(list.items);
      this.unread.set(list.unread);
      this.error.set(null);
    } catch {
      // Sem rede (ou fora do ar): mantém o que já estava na tela.
      if (this.items() === null) this.error.set(genericError());
    }
  }

  /** Marca tudo como lido (ao abrir o painel). */
  async markAllRead(): Promise<void> {
    if (this.unread() === 0) return;
    this.unread.set(0);
    this.items.update((items) => items?.map((item) => ({ ...item, read: true })) ?? null);
    await fetch('/api/me/notifications/read', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: '{}',
    }).catch(() => undefined);
  }

  /** Aceita ou recusa um convite e recarrega a lista (o estado do aviso muda). */
  async answer(item: AppNotification, accept: boolean): Promise<Result<unknown>> {
    const result = await this.send(item, accept);
    await this.load();
    return result;
  }

  private send(item: AppNotification, accept: boolean): Promise<Result<unknown>> {
    if (item.type === 'space.invitation')
      return this.wiki.answerSpaceInvitation(item.data.invitationId, accept);
    if (item.type === 'workspace.invitation')
      return accept
        ? this.workspaces.accept(item.data.invitationId)
        : this.workspaces.reject(item.data.invitationId);
    return Promise.resolve({ error: genericError() });
  }
}
