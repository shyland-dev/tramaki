/**
 * Sessão colaborativa (ao vivo) de uma página de Staging (ADR 0008). Abre quando alguém que pode editar
 * abre a página e fecha sozinha quando a última pessoa sai. O conteúdo fica salvo como rascunho do
 * Staging (a sessão seguinte continua dele); a revisão imutável nasce no pedido de promoção.
 */
import type { DiffLine } from './diff.ts';

export const SESSION_STATUSES = ['open', 'finalized', 'abandoned'] as const;
export type SessionStatus = (typeof SESSION_STATUSES)[number];

export interface CollabSession {
  id: string;
  pageId: string;
  status: SessionStatus;
  /** Revisão de onde a sessão partiu (null = página sem revisão). */
  baseRevisionId: string | null;
  startedBy: { id: string; name: string } | null;
  createdAt: string;
}

/** Nome do documento no Hocuspocus. */
export function sessionDocumentName(sessionId: string): string {
  return `session:${sessionId}`;
}

export function sessionIdFromDocument(documentName: string): string | null {
  return documentName.startsWith('session:') ? documentName.slice('session:'.length) || null : null;
}

/** Rascunho do Staging: o conteúdo da sessão mais recente da página (aberta ou fechada). */
export interface StagingDraft {
  sessionId: string;
  status: SessionStatus;
  content: Record<string, unknown>;
  contentMd: string;
  updatedAt: string;
  /** Quem editou o rascunho nesta sessão, do mais antigo ao mais recente. */
  editors: { id: string; name: string }[];
}

/** Resultado do fechamento (rota interna): `changed` diz se a sessão mudou o texto. */
export interface SessionClosed {
  changed: boolean;
}

/** Resposta do server ao collab: quem é a pessoa e o que ela pode fazer na sessão. */
export interface SessionAccess {
  sessionId: string;
  workspaceId: string;
  pageId: string;
  user: { id: string; name: string };
  readOnly: boolean;
}

/** Mensagens sem estado (stateless) entre web e collab. */
export type SessionMessage = {
  /** A sessão fechou (todos saíram e alguém voltou bem na hora): o web abre uma sessão nova. */
  type: 'closed';
};

/** Cabeçalho do segredo compartilhado entre collab e server (rotas internas). */
export const COLLAB_SECRET_HEADER = 'x-tramaki-collab-secret';

/** 409 ao salvar à mão com uma sessão aberta: a edição tem de entrar pela sessão. */
export interface SessionOpenError {
  message: string;
  code: 'session_open';
  sessionId: string;
}

/** Diff do que uma sessão mudou (Markdown do início × o rascunho atual). */
export interface SessionDiff {
  lines: DiffLine[];
  added: number;
  removed: number;
}
