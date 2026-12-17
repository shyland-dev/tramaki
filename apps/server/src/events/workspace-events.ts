import { EventEmitter } from 'node:events';
import { auditCategory, type AuditAction, type WorkspaceChange } from '@tramaki/shared';
import { LiveChannel } from './live-channel.js';

/**
 * Avisos de mudança por workspace (#162, ADR 0018), em memória do processo do server.
 * Cada evento de auditoria vira um aviso com a categoria (pages, members, promotions...), sem
 * conteúdo: o cliente só sabe o que recarregar e busca pela API, com as permissões de sempre.
 */
export const workspaceChanges = new LiveChannel<WorkspaceChange>('change');

/**
 * O evento de auditoria pode ter sido gravado dentro de uma transação ainda aberta. Esperar um
 * pouco antes de avisar evita o cliente buscar antes do commit; vários avisos iguais nesse
 * intervalo viram um só.
 */
export const CHANGE_DELAY_MS = 300;
const pending = new Set<string>();

export function publishChange(workspaceId: string, action: AuditAction): void {
  setTimeout(() => actionBus.emit('action', workspaceId, action), CHANGE_DELAY_MS).unref();
  const change = auditCategory(action);
  const key = `${workspaceId}|${change}`;
  if (pending.has(key)) return;
  pending.add(key);
  setTimeout(() => {
    pending.delete(key);
    workspaceChanges.publish(workspaceId, change);
  }, CHANGE_DELAY_MS).unref();
}

const actionBus = new EventEmitter();
actionBus.setMaxListeners(0);

/** Toda ação do workspace, uma a uma e depois do commit (envio para o Git, ADR 0032). */
export function onWorkspaceAction(
  listener: (workspaceId: string, action: AuditAction) => void,
): () => void {
  actionBus.on('action', listener);
  return () => actionBus.off('action', listener);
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
