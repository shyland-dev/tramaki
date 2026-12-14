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
