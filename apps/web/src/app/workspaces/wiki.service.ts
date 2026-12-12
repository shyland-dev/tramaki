import { Injectable } from '@angular/core';
import type {
  ActivityQuery,
  CollabSession,
  SessionFinalized,
  AuditEvent,
  PageCreate,
  PageNode,
  Revision,
  RevisionCreate,
  RevisionDiff,
  RevisionSummary,
  Space,
  SpaceCreate,
} from '@tramaki/shared';
import { GENERIC_ERROR } from '../auth/auth-errors';
import type { Result } from './workspace.service';

/** Cliente da API de spaces e páginas (/api/workspaces/:workspaceId/...). */
@Injectable({ providedIn: 'root' })
export class WikiService {
  listSpaces(workspaceId: string): Promise<Result<Space[]>> {
    return call(`${base(workspaceId)}/spaces`);
  }

  createSpace(workspaceId: string, input: SpaceCreate): Promise<Result<Space>> {
    return call(`${base(workspaceId)}/spaces`, 'POST', input);
  }

  listPages(workspaceId: string, spaceId: string): Promise<Result<PageNode[]>> {
    return call(`${base(workspaceId)}/spaces/${encodeURIComponent(spaceId)}/pages`);
  }

  /** Todas as páginas do workspace (para sugerir links e achar links quebrados). */
  listAllPages(workspaceId: string): Promise<Result<PageNode[]>> {
    return call(`${base(workspaceId)}/pages`);
  }

  /** Páginas que citam esta (painel "Mencionada em"). */
  backlinks(workspaceId: string, pageId: string): Promise<Result<PageNode[]>> {
    return call(`${base(workspaceId)}/pages/${encodeURIComponent(pageId)}/backlinks`);
  }

  /** Sessão ao vivo aberta na página (null se não houver). */
  currentSession(
    workspaceId: string,
    pageId: string,
  ): Promise<Result<{ session: CollabSession | null }>> {
    return call(`${base(workspaceId)}/pages/${encodeURIComponent(pageId)}/session`);
  }

  /** Abre a sessão ao vivo da página (ou devolve a que já está aberta). */
  startSession(workspaceId: string, pageId: string): Promise<Result<CollabSession>> {
    return call(`${base(workspaceId)}/pages/${encodeURIComponent(pageId)}/session`, 'POST', {});
  }

  /** Fecha a sessão e gera a revisão com o estado Yjs de quem finaliza (base64). */
  finalizeSession(
    workspaceId: string,
    sessionId: string,
    update: string,
  ): Promise<Result<SessionFinalized>> {
    return call(`${base(workspaceId)}/sessions/${encodeURIComponent(sessionId)}/finalize`, 'POST', {
      update,
    });
  }

  createPage(workspaceId: string, spaceId: string, input: PageCreate): Promise<Result<PageNode>> {
    return call(`${base(workspaceId)}/spaces/${encodeURIComponent(spaceId)}/pages`, 'POST', input);
  }

  deletePage(workspaceId: string, pageId: string): Promise<Result<null>> {
    return call(`${base(workspaceId)}/pages/${encodeURIComponent(pageId)}`, 'DELETE');
  }

  /** Página com a revisão mais recente do Staging (null se ainda não houver). */
  staging(
    workspaceId: string,
    pageId: string,
  ): Promise<Result<{ page: PageNode; revision: Revision | null }>> {
    return call(`${base(workspaceId)}/pages/${encodeURIComponent(pageId)}/staging`);
  }

  listRevisions(workspaceId: string, pageId: string): Promise<Result<RevisionSummary[]>> {
    return call(`${base(workspaceId)}/pages/${encodeURIComponent(pageId)}/revisions`);
  }

  /** Diff do Markdown entre revisões (`from` null = página vazia; `to` null = a mais recente). */
  diff(
    workspaceId: string,
    pageId: string,
    from: string | null,
    to: string | null,
  ): Promise<Result<RevisionDiff>> {
    const query = new URLSearchParams();
    if (from) query.set('from', from);
    if (to) query.set('to', to);
    return call(`${base(workspaceId)}/pages/${encodeURIComponent(pageId)}/diff?${query}`);
  }

  revision(workspaceId: string, pageId: string, revisionId: string): Promise<Result<Revision>> {
    return call(
      `${base(workspaceId)}/pages/${encodeURIComponent(pageId)}/revisions/${encodeURIComponent(revisionId)}`,
    );
  }

  /** Log de auditoria do workspace (ou da página, com `pageId`), mais recentes primeiro. */
  activity(workspaceId: string, query: Partial<ActivityQuery>): Promise<Result<AuditEvent[]>> {
    const params = new URLSearchParams();
    for (const [key, value] of Object.entries(query)) {
      if (value !== undefined) params.set(key, String(value));
    }
    return call(`${base(workspaceId)}/activity?${params}`);
  }

  /** Salvamento manual: gera uma revisão imutável. 409 se outra pessoa salvou antes. */
  saveRevision(
    workspaceId: string,
    pageId: string,
    input: RevisionCreate,
  ): Promise<Result<Revision>> {
    return call(
      `${base(workspaceId)}/pages/${encodeURIComponent(pageId)}/revisions`,
      'POST',
      input,
    );
  }
}

const base = (workspaceId: string) => `/api/workspaces/${encodeURIComponent(workspaceId)}`;

// 400 e 409 trazem mensagens em pt-BR do server; o resto vira a mensagem genérica.
async function call<T>(url: string, method = 'GET', body?: unknown): Promise<Result<T>> {
  try {
    const response = await fetch(url, {
      method,
      headers: body === undefined ? undefined : { 'Content-Type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    if (response.status === 204) return { data: null as T };
    const payload = (await response.json().catch(() => null)) as unknown;
    if (response.ok) return { data: payload as T };
    return { error: serverMessage(response.status, payload), status: response.status };
  } catch {
    return { error: GENERIC_ERROR };
  }
}

function serverMessage(status: number, payload: unknown): string {
  if (status !== 400 && status !== 409) return GENERIC_ERROR;
  const message = (payload as { message?: unknown } | null)?.message;
  if (Array.isArray(message) && typeof message[0] === 'string') return message[0];
  return typeof message === 'string' ? message : GENERIC_ERROR;
}
