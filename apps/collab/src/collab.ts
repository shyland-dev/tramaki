import { Server } from '@hocuspocus/server';
import { and, eq, schema, type Db } from '@tramaki/db';
import { sessionIdFromDocument, type SessionAccess, type SessionMessage } from '@tramaki/shared';
import * as Y from 'yjs';

const { collabSession } = schema;

export interface CollabOptions {
  db: Db;
  /** URL interna do server (ex.: http://server:3000), para conferir quem conecta. */
  serverUrl: string;
  port: number;
  /** Para testes: substitui o fetch global. */
  fetch?: typeof fetch;
}

/** Contexto de cada conexão: quem é e o que pode (vem do server). */
interface Context {
  access: SessionAccess;
}

/**
 * Pergunta ao server, com o cookie de quem conecta, se a pessoa pode entrar na sessão.
 * O collab não guarda regra de permissão: quem decide é o server (mesma regra da API).
 */
export async function authorize(
  options: Pick<CollabOptions, 'serverUrl' | 'fetch'>,
  documentName: string,
  cookie: string | null,
): Promise<SessionAccess> {
  const sessionId = sessionIdFromDocument(documentName);
  if (!sessionId || !cookie) throw new Error('Sem permissão');
  const response = await (options.fetch ?? fetch)(
    `${options.serverUrl}/api/collab/sessions/${encodeURIComponent(sessionId)}/access`,
    { headers: { cookie } },
  );
  if (!response.ok)
    throw new Error(response.status === 409 ? 'Sessão finalizada' : 'Sem permissão');
  return (await response.json()) as SessionAccess;
}

export function createCollab(options: CollabOptions): Server<Context> {
  const { db } = options;
  const server = new Server<Context>({
    port: options.port,
    quiet: true,
    // Grava 2 s depois da última edição, e no máximo a cada 10 s durante digitação contínua.
    debounce: 2000,
    maxDebounce: 10000,

    async onAuthenticate({ documentName, requestHeaders, connectionConfig }) {
      const access = await authorize(options, documentName, requestHeaders.get('cookie'));
      // Leitora vê as edições ao vivo, mas o collab recusa as alterações dela.
      connectionConfig.readOnly = access.readOnly;
      return { access };
    },

    // O estado inicial (a revisão base) é gravado pelo server quando a sessão abre.
    async onLoadDocument({ documentName, document }) {
      const sessionId = sessionIdFromDocument(documentName)!;
      const [row] = await db
        .select({ ydoc: collabSession.ydoc })
        .from(collabSession)
        .where(eq(collabSession.id, sessionId))
        .limit(1);
      if (row?.ydoc) Y.applyUpdate(document, row.ydoc);
      return document;
    },

    // Só grava sessão aberta: depois de finalizada, o estado não muda mais.
    async onStoreDocument({ documentName, document }) {
      const sessionId = sessionIdFromDocument(documentName)!;
      await db
        .update(collabSession)
        .set({ ydoc: Y.encodeStateAsUpdate(document), updatedAt: new Date() })
        .where(and(eq(collabSession.id, sessionId), eq(collabSession.status, 'open')));
    },

    // Quem finalizou avisa os outros. O collab confere no banco antes de repassar e desconectar todos.
    async onStateless({ documentName, document, payload }) {
      let message: SessionMessage;
      try {
        message = JSON.parse(payload) as SessionMessage;
      } catch {
        return;
      }
      if (message.type !== 'finalized') return;
      const sessionId = sessionIdFromDocument(documentName)!;
      const [row] = await db
        .select({ status: collabSession.status })
        .from(collabSession)
        .where(eq(collabSession.id, sessionId))
        .limit(1);
      if (!row || row.status === 'open') return;
      document.broadcastStateless(payload);
      // Dá tempo de a mensagem chegar antes de fechar as conexões.
      setTimeout(() => server.hocuspocus.closeConnections(documentName), 500);
    },
  });
  return server;
}
