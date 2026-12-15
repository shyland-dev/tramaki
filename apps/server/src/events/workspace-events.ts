import { EventEmitter } from 'node:events';
import { auditCategory, type AuditAction, type WorkspaceChange } from '@tramaki/shared';

/**
 * Avisos de mudança por workspace (#162, ADR 0018), em memória do processo do server.
 * Cada evento de auditoria vira um aviso com a categoria (pages, members, promotions...), sem
 * conteúdo: o cliente só sabe o que recarregar e busca pela API, com as permissões de sempre.
 */
const bus = new EventEmitter();
// Uma conexão SSE é um listener; muitas abas abertas não são vazamento.
bus.setMaxListeners(0);

/**
 * O evento de auditoria pode ter sido gravado dentro de uma transação ainda aberta. Esperar um
 * pouco antes de avisar evita o cliente buscar antes do commit; vários avisos iguais nesse
 * intervalo viram um só.
 */
export const CHANGE_DELAY_MS = 300;
const pending = new Set<string>();

export function publishChange(workspaceId: string, action: AuditAction): void {
  const change = auditCategory(action);
  const key = `${workspaceId}|${change}`;
  if (pending.has(key)) return;
  pending.add(key);
  setTimeout(() => {
    pending.delete(key);
    bus.emit(workspaceId, change);
  }, CHANGE_DELAY_MS).unref();
}

/** Escuta as mudanças de um workspace. Devolve a função que para de escutar. */
export function onChange(
  workspaceId: string,
  listener: (change: WorkspaceChange) => void,
): () => void {
  bus.on(workspaceId, listener);
  return () => bus.off(workspaceId, listener);
}

/**
 * Conteúdo ou título de uma página mudou (criada, editada, sessão fechada, revisão, publicação ou
 * exclusão). Usado pela indexação da busca semântica (ADR 0027); só o id, sem conteúdo.
 */
const pageBus = new EventEmitter();
pageBus.setMaxListeners(0);

export function publishPageChange(workspaceId: string, pageId: string): void {
  // Mesma espera dos avisos acima: quem escuta lê o banco depois do commit da transação.
  setTimeout(() => pageBus.emit('page', workspaceId, pageId), CHANGE_DELAY_MS).unref();
}

export function onPageChange(listener: (workspaceId: string, pageId: string) => void): () => void {
  pageBus.on('page', listener);
  return () => pageBus.off('page', listener);
}
