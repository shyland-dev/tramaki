import { z } from 'zod';

/** Sessão colaborativa (ao vivo) de uma página de Staging. Finalizar gera uma revisão `origin=session`. */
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

/** Tamanho máximo do estado Yjs enviado ao finalizar (base64). */
export const MAX_SESSION_UPDATE_CHARS = 4 * 1024 * 1024;

export const sessionFinalizeSchema = z.object({
  /** Estado Yjs de quem finaliza (`Y.encodeStateAsUpdate`), em base64: junta com o salvo pelo collab. */
  update: z.base64().max(MAX_SESSION_UPDATE_CHARS),
});
export type SessionFinalize = z.infer<typeof sessionFinalizeSchema>;

/** Resultado de finalizar: a revisão criada, ou null quando nada mudou desde a revisão base. */
export interface SessionFinalized {
  session: CollabSession;
  revision: { id: string; number: number } | null;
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
  type: 'finalized';
  by: string;
  revisionNumber: number | null;
};

/** 409 ao salvar à mão com uma sessão aberta: a edição tem de entrar pela sessão. */
export interface SessionOpenError {
  message: string;
  code: 'session_open';
  sessionId: string;
}
