import { Injectable, inject, signal } from '@angular/core';
import type { AppNotification, NotificationList } from '@tramaki/shared';
import { genericError } from '../auth/auth-errors';
import { WorkspaceService, type Result } from '../workspaces/workspace.service';

/**
 * Notificações da pessoa logada (ADR 0028): a lista vem da API e o SSE `/api/me/events` só avisa
 * que mudou. Ligado pelo shell das telas logadas.
 */
@Injectable({ providedIn: 'root' })
export class NotificationsService {
  private readonly workspaces = inject(WorkspaceService);

  readonly items = signal<AppNotification[] | null>(null);
  readonly unread = signal(0);
  readonly error = signal<string | null>(null);

  /** Abre o SSE e carrega a lista. O EventSource reconecta sozinho; devolve a função que fecha. */
  listen(): () => void {
    void this.load();
    if (typeof EventSource === 'undefined') return () => undefined;
    const source = new EventSource('/api/me/events');
    source.addEventListener('notification', () => void this.load());
    return () => source.close();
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
  async answer(item: AppNotification, accept: boolean): Promise<Result<true>> {
    if (item.type !== 'workspace.invitation') return { error: genericError() };
    const id = item.data.invitationId;
    const result = accept ? await this.workspaces.accept(id) : await this.workspaces.reject(id);
    await this.load();
    return result;
  }
}
