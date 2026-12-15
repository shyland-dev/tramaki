import { Injectable, inject } from '@angular/core';
import type { ProductionView } from '@tramaki/shared';
import { WikiService } from '../workspaces/wiki.service';
import { OfflineStore, offlineKeys } from './offline-store';

/** Limite de texto salvo por workspace (ADR 0021); o que passar disso fica só online. */
export const OFFLINE_WORKSPACE_LIMIT = 25 * 1024 * 1024;

/**
 * Mantém o Publicado de um workspace salvo no aparelho (ADR 0021). Compara o número da revisão de
 * cada página publicada com o salvo, baixa só as que mudaram (uma por vez) e apaga as que saíram.
 * As respostas ficam salvas pelo próprio WikiService (`production`, `publishedPages`, `listAllPages`).
 */
@Injectable({ providedIn: 'root' })
export class OfflineSync {
  private readonly wiki = inject(WikiService);
  private readonly store = inject(OfflineStore);
  private readonly running = new Set<string>();

  async sync(workspaceId: string): Promise<void> {
    // Sem rede o WikiService devolve o salvo: não há o que sincronizar.
    if (this.running.has(workspaceId) || !navigator.onLine) return;
    if (!(await this.store.savedUser())) return;
    this.running.add(workspaceId);
    try {
      const published = await this.wiki.publishedPages(workspaceId);
      if (!published.data) return;
      await this.wiki.listAllPages(workspaceId);

      const current = new Set(published.data.map((page) => page.pageId));
      for (const key of await this.store.keys(offlineKeys.pagePrefix(workspaceId))) {
        const pageId = key.slice(offlineKeys.pagePrefix(workspaceId).length);
        if (!current.has(pageId)) await this.store.delete(key);
      }

      let size = 0;
      for (const page of published.data) {
        const key = offlineKeys.page(workspaceId, page.pageId);
        if (size > OFFLINE_WORKSPACE_LIMIT) {
          await this.store.delete(key);
          continue;
        }
        let saved = await this.store.load<ProductionView>(key);
        if (saved?.revision?.number !== page.revisionNumber) {
          const result = await this.wiki.production(workspaceId, page.pageId);
          // Erro do server (ou a rede caiu no meio): tenta de novo na próxima sincronização.
          if (result.error !== undefined) return;
          saved = result.data;
        }
        size += JSON.stringify(saved).length;
        if (size > OFFLINE_WORKSPACE_LIMIT) await this.store.delete(key);
      }
    } finally {
      this.running.delete(workspaceId);
    }
  }
}
