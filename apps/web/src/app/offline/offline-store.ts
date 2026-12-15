import { Injectable, inject } from '@angular/core';
import type { CurrentUser } from '../auth/auth.service';
import { OFFLINE_BACKEND } from './offline-db';

/** Por quanto tempo o salvo vale sem o servidor confirmar a sessão (ADR 0021). */
export const OFFLINE_MAX_AGE_MS = 30 * 24 * 60 * 60 * 1000;

interface SavedSession {
  user: CurrentUser;
  /** Última vez que o servidor confirmou a sessão (ms desde 1970). */
  confirmedAt: number;
}

/** Chaves do que fica salvo. Tudo pertence à pessoa da sessão salva. */
export const offlineKeys = {
  workspaces: 'workspaces',
  workspace: (slug: string) => `workspace:${slug}`,
  access: (workspaceId: string) => `access:${workspaceId}`,
  pages: (workspaceId: string) => `pages:${workspaceId}`,
  published: (workspaceId: string) => `published:${workspaceId}`,
  pagePrefix: (workspaceId: string) => `page:${workspaceId}:`,
  page: (workspaceId: string, pageId: string) => `page:${workspaceId}:${pageId}`,
};

/**
 * O que fica no aparelho para ler sem rede (ADR 0021): a pessoa da última sessão confirmada e o
 * Publicado dos workspaces dela. Vale por 30 dias sem confirmação; sair da conta apaga tudo.
 */
@Injectable({ providedIn: 'root' })
export class OfflineStore {
  private readonly backend = inject(OFFLINE_BACKEND);

  /** O servidor confirmou a sessão: renova o prazo. Outra pessoa no aparelho apaga o salvo antes. */
  async rememberUser(user: CurrentUser, now = Date.now()): Promise<void> {
    const saved = await this.backend.get<SavedSession>('session');
    if (saved && saved.user.id !== user.id) await this.backend.clear();
    await this.backend.set('session', { user, confirmedAt: now } satisfies SavedSession);
  }

  /** Pessoa salva, se a última confirmação tem menos de 30 dias; se passou, apaga tudo. */
  async savedUser(now = Date.now()): Promise<CurrentUser | null> {
    const saved = await this.backend.get<SavedSession>('session');
    if (!saved) return null;
    if (now - saved.confirmedAt > OFFLINE_MAX_AGE_MS) {
      await this.backend.clear();
      return null;
    }
    return saved.user;
  }

  /** Data da última confirmação da sessão (o aviso offline mostra "salvo em ..."). */
  async confirmedAt(): Promise<number | null> {
    return (await this.backend.get<SavedSession>('session'))?.confirmedAt ?? null;
  }

  load<T>(key: string): Promise<T | undefined> {
    return this.backend.get<T>(key);
  }

  /** Só guarda com uma sessão salva: sem ela, o conteúdo não teria dono para apagar depois. */
  async save(key: string, value: unknown): Promise<void> {
    if (await this.backend.get<SavedSession>('session')) await this.backend.set(key, value);
  }

  delete(key: string): Promise<void> {
    return this.backend.delete(key);
  }

  keys(prefix: string): Promise<string[]> {
    return this.backend.keys(prefix);
  }

  /** Sair da conta (ou sessão recusada pelo servidor): nada fica no aparelho. */
  clear(): Promise<void> {
    return this.backend.clear();
  }
}
