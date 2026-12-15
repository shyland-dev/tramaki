import { Injectable, inject } from '@angular/core';
import type { PageNode } from '@tramaki/shared';
import * as Y from 'yjs';
import { OfflineStore } from './offline-store';

/**
 * Rascunho de uma página guardado no aparelho (ADR 0024): o documento Yjs da sessão ao vivo e o
 * ponto até onde o servidor já confirmou. O que veio depois desse ponto são as edições offline.
 */
export interface SavedDraft {
  page: PageNode;
  /** Estado completo do documento (Yjs). */
  update: Uint8Array;
  /** Vetor de estado da última vez que o collab confirmou tudo. */
  base: Uint8Array;
  /** Há edições feitas aqui que o servidor ainda não recebeu. */
  dirty: boolean;
  editedAt: number;
}

const key = (workspaceId: string, pageId: string) => `draft:${workspaceId}:${pageId}`;

@Injectable({ providedIn: 'root' })
export class OfflineDrafts {
  private readonly store = inject(OfflineStore);

  load(workspaceId: string, pageId: string): Promise<SavedDraft | undefined> {
    return this.store.load<SavedDraft>(key(workspaceId, pageId));
  }

  save(workspaceId: string, draft: SavedDraft): Promise<void> {
    return this.store.save(key(workspaceId, draft.page.id), draft);
  }

  clear(workspaceId: string, pageId: string): Promise<void> {
    return this.store.delete(key(workspaceId, pageId));
  }
}

/**
 * O documento do servidor continua o histórico em que as edições offline foram feitas? Sim quando
 * tudo o que o servidor já tinha confirmado (`base`) ainda está nele. Não quando a página ganhou uma
 * revisão nova e a sessão recomeçou do zero: juntar duplicaria o texto.
 */
export function continuesFrom(base: Uint8Array, server: Uint8Array): boolean {
  const serverClocks = Y.decodeStateVector(server);
  for (const [client, clock] of Y.decodeStateVector(base)) {
    if ((serverClocks.get(client) ?? 0) < clock) return false;
  }
  return true;
}

/** Só as edições feitas depois de `base` (o resto o servidor já tem). */
export function offlineChanges(update: Uint8Array, base: Uint8Array): Uint8Array {
  const doc = new Y.Doc();
  Y.applyUpdate(doc, update);
  const changes = Y.encodeStateAsUpdate(doc, base);
  doc.destroy();
  return changes;
}
