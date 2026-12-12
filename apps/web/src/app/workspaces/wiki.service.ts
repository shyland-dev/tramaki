import { Injectable } from '@angular/core';
import type { PageCreate, PageNode, Space, SpaceCreate } from '@tramaki/shared';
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

  createPage(workspaceId: string, spaceId: string, input: PageCreate): Promise<Result<PageNode>> {
    return call(`${base(workspaceId)}/spaces/${encodeURIComponent(spaceId)}/pages`, 'POST', input);
  }

  deletePage(workspaceId: string, pageId: string): Promise<Result<null>> {
    return call(`${base(workspaceId)}/pages/${encodeURIComponent(pageId)}`, 'DELETE');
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
    return { error: serverMessage(response.status, payload) };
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
