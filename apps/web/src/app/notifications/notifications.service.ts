import { Injectable, inject, signal } from '@angular/core';
import type { AppNotification, NotificationList, NotificationsRead } from '@tramaki/shared';
import { genericError } from '../auth/auth-errors';
import { PushService } from './push.service';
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
  private readonly push = inject(PushService);

  readonly items = signal<AppNotification[] | null>(null);
  readonly unread = signal(0);
  /** Filtro do painel: só as não lidas (o server filtra, porque a lista tem limite). */
  readonly onlyUnread = signal(false);
  readonly error = signal<string | null>(null);
  /** Sobe a cada aviso ao vivo: a lista de workspaces da Home recarrega junto. */
  readonly changes = signal(0);

  /** Carrega a lista e escuta os avisos ao vivo. Devolve a função que fecha. */
  listen(): () => void {
    void this.load();
    void this.push.sync();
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
    const onlyUnread = this.onlyUnread();
    try {
      const response = await fetch(`/api/me/notifications${onlyUnread ? '?unread=true' : ''}`);
      if (!response.ok) throw new Error(String(response.status));
      const list = (await response.json()) as NotificationList;
      // O filtro mudou enquanto a lista vinha: vale a resposta do filtro atual.
      if (onlyUnread !== this.onlyUnread()) return;
      this.items.set(list.items);
      this.unread.set(list.unread);
      this.error.set(null);
    } catch {
      // Sem rede (ou fora do ar): mantém o que já estava na tela.
      if (this.items() === null) this.error.set(genericError());
    }
  }

  filter(onlyUnread: boolean): Promise<void> {
    this.onlyUnread.set(onlyUnread);
    return this.load();
  }

  async markAllRead(): Promise<void> {
    if (this.unread() === 0) return;
    this.unread.set(0);
    this.items.update((items) => items?.map((item) => ({ ...item, read: true })) ?? null);
    await this.sendRead({ read: true });
  }

  /** Marca uma notificação como lida ou não lida; a tela muda na hora. */
  async setRead(item: AppNotification, read: boolean): Promise<void> {
    if (item.read === read) return;
    this.unread.update((count) => Math.max(0, count + (read ? -1 : 1)));
    this.items.update(
      (items) => items?.map((other) => (other.id === item.id ? { ...other, read } : other)) ?? null,
    );
    await this.sendRead({ ids: [item.id], read });
  }

  /** Se o server não aceitar, a lista volta ao que está gravado. */
  private async sendRead(body: NotificationsRead): Promise<void> {
    const response = await fetch('/api/me/notifications/read', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      // Abrir o aviso troca de tela: o pedido termina mesmo assim.
      keepalive: true,
    }).catch(() => null);
    if (!response?.ok) await this.load();
  }

  /** Aceita ou recusa um convite e recarrega a lista (o estado do aviso muda). */
  async answer(item: AppNotification, accept: boolean): Promise<Result<unknown>> {
    const result = await this.send(item, accept);
    if (result.error === undefined) await this.setRead(item, true);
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
