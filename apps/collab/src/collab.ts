import { Server } from '@hocuspocus/server';
import { and, eq, schema, type Db } from '@tramaki/db';
import {
  COLLAB_SECRET_HEADER,
  sessionDocumentName,
  sessionIdFromDocument,
  type SessionAccess,
  type SessionMessage,
} from '@tramaki/shared';
import { toMarkdown, yUpdatesToDocument } from '@tramaki/shared/editor';
import * as Y from 'yjs';
import { Authorship } from './authorship.ts';

const { collabSession } = schema;

export interface CollabOptions {
  db: Db;
  /** URL interna do server (ex.: http://server:3000), para conferir quem conecta e fechar sessões. */
  serverUrl: string;
  /** Segredo compartilhado com o server (`COLLAB_SECRET`), para a rota interna de fechar sessão. */
  secret: string;
  port: number;
  /** Espera depois que a última pessoa sai, antes de fechar a sessão (recarregar a página não fecha). */
  closeDelayMs: number;
  /** Para testes: substitui o fetch global. */
  fetch?: typeof fetch;
}

/** Contexto de cada conexão: quem é e o que pode (vem do server). */
interface Context {
  access: SessionAccess;
  /** Cookie de quem conectou, para conferir o acesso de novo (só na memória). */
  cookie: string | null;
}

/** O server respondeu que a pessoa não pode entrar (diferente de o server não responder). */
export class AccessDenied extends Error {}

/** Tentativas de fechar uma sessão quando o server não responde. */
const MAX_CLOSE_ATTEMPTS = 5;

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
  if (!sessionId || !cookie) throw new AccessDenied('Sem permissão');
  const response = await (options.fetch ?? fetch)(
    `${options.serverUrl}/api/collab/sessions/${encodeURIComponent(sessionId)}/access`,
    { headers: { cookie } },
  );
  if (response.status >= 500) throw new Error(`server respondeu ${response.status}`);
  if (!response.ok)
    throw new AccessDenied(response.status === 409 ? 'Sessão finalizada' : 'Sem permissão');
  return (await response.json()) as SessionAccess;
}

/** Quem editou, do mais antigo ao mais recente: quem edita de novo vai para o fim. */
export function touchEditor(editors: string[], userId: string): string[] {
  return [...editors.filter((id) => id !== userId), userId];
}

/**
 * Servidor Hocuspocus das sessões ao vivo (ADR 0008). A sessão vive enquanto alguém estiver conectado;
 * quando a última pessoa sai (e não volta em `closeDelayMs`), o collab pede ao server para fechar.
 * O conteúdo fica salvo como rascunho do Staging (Yjs, JSON e Markdown), sem gerar revisão.
 */
export function createCollab(options: CollabOptions) {
  const { db } = options;
  /** Quem editou cada documento (vai para o banco junto com o Yjs). */
  const editors = new Map<string, string[]>();
  /** Autoria do texto de cada documento (ADR 0029), gravada junto com o rascunho. */
  const authorship = new Map<string, Authorship>();
  const closeTimers = new Map<string, ReturnType<typeof setTimeout>>();

  const cancelClose = (documentName: string) => {
    clearTimeout(closeTimers.get(documentName));
    closeTimers.delete(documentName);
  };

  const scheduleClose = (documentName: string, attempt = 1) => {
    cancelClose(documentName);
    closeTimers.set(
      documentName,
      setTimeout(() => void closeIfEmpty(documentName, attempt), options.closeDelayMs),
    );
  };

  async function closeIfEmpty(documentName: string, attempt: number): Promise<void> {
    closeTimers.delete(documentName);
    if ((server.hocuspocus.documents.get(documentName)?.getConnectionsCount() ?? 0) > 0) return;
    const sessionId = sessionIdFromDocument(documentName)!;
    try {
      const response = await (options.fetch ?? fetch)(
        `${options.serverUrl}/api/internal/collab/sessions/${encodeURIComponent(sessionId)}/close`,
        { method: 'POST', headers: { [COLLAB_SECRET_HEADER]: options.secret } },
      );
      if (!response.ok) throw new Error(`server respondeu ${response.status}`);
      editors.delete(documentName);
      authorship.delete(documentName);
      // Alguém entrou bem na hora: avisa e desconecta; o web abre uma sessão nova.
      const document = server.hocuspocus.documents.get(documentName);
      if (document && document.getConnectionsCount() > 0) {
        const message: SessionMessage = { type: 'closed' };
        document.broadcastStateless(JSON.stringify(message));
        setTimeout(() => server.hocuspocus.closeConnections(documentName), 500);
      }
    } catch (error) {
      console.error(`collab: não deu para fechar a sessão ${sessionId}:`, String(error));
      if (attempt < MAX_CLOSE_ATTEMPTS) scheduleClose(documentName, attempt + 1);
    }
  }

  const server = new Server<Context>({
    port: options.port,
    quiet: true,
    // Grava 2 s depois da última edição, e no máximo a cada 10 s durante digitação contínua.
    debounce: 2000,
    maxDebounce: 10000,

    async onAuthenticate({ documentName, requestHeaders, connectionConfig }) {
      const cookie = requestHeaders.get('cookie');
      const access = await authorize(options, documentName, cookie);
      // Leitora vê as edições ao vivo, mas o collab recusa as alterações dela.
      connectionConfig.readOnly = access.readOnly;
      // Voltou alguém antes do prazo: a sessão continua.
      cancelClose(documentName);
      return { access, cookie };
    },

    // O estado inicial (a revisão base) é gravado pelo server quando a sessão abre.
    async onLoadDocument({ documentName, document }) {
      const sessionId = sessionIdFromDocument(documentName)!;
      const [row] = await db
        .select({
          ydoc: collabSession.ydoc,
          editorIds: collabSession.editorIds,
          blame: collabSession.blame,
        })
        .from(collabSession)
        .where(eq(collabSession.id, sessionId))
        .limit(1);
      if (row?.ydoc) Y.applyUpdate(document, row.ydoc);
      editors.set(documentName, row?.editorIds ?? []);
      authorship.set(documentName, new Authorship(document, row?.blame ?? null));
      return document;
    },

    async onChange({ documentName, context, update }) {
      const user = context?.access?.user;
      if (!user || context.access.readOnly) return;
      editors.set(documentName, touchEditor(editors.get(documentName) ?? [], user.id));
      authorship.get(documentName)?.record(update, user.id);
    },

    // Só grava sessão aberta: depois de fechada, o estado não muda mais. O JSON e o Markdown vão junto,
    // para a leitura do rascunho (web, agentes, busca) não precisar abrir o Yjs.
    async onStoreDocument({ documentName, document }) {
      const sessionId = sessionIdFromDocument(documentName)!;
      const ydoc = Y.encodeStateAsUpdate(document);
      const content = yUpdatesToDocument([ydoc]);
      await db
        .update(collabSession)
        .set({
          ydoc,
          contentJson: content,
          contentMd: toMarkdown(content),
          blame: authorship.get(documentName)?.settle(document, content),
          editorIds: editors.get(documentName) ?? [],
          updatedAt: new Date(),
        })
        .where(and(eq(collabSession.id, sessionId), eq(collabSession.status, 'open')));
    },

    async onDisconnect({ documentName, clientsCount }) {
      if (clientsCount === 0) scheduleClose(documentName);
    },
  });

  return {
    server,
    /**
     * Sessões abertas sem ninguém conectado: ganham o prazo normal e fecham como rascunho (sem
     * revisão, ADR 0008). Roda ao subir (queda ou restart do collab) e de tempos em tempos, para
     * pegar a sessão que o web abriu sem nunca conectar e a que esgotou as tentativas de fechar.
     * Não mexe em quem tem conexão nem em quem já tem o fechamento agendado.
     */
    async sweep(): Promise<number> {
      const open = await db
        .select({ id: collabSession.id })
        .from(collabSession)
        .where(eq(collabSession.status, 'open'));
      const idle = open
        .map(({ id }) => sessionDocumentName(id))
        .filter(
          (name) =>
            !closeTimers.has(name) &&
            (server.hocuspocus.documents.get(name)?.getConnectionsCount() ?? 0) === 0,
        );
      for (const name of idle) scheduleClose(name);
      return idle.length;
    },
    /**
     * Confere de novo o acesso de quem está conectado: conta bloqueada, sessão encerrada, saída do
     * workspace ou troca de papel valem também para a edição que já estava aberta (ADR 0030).
     * Server fora do ar não derruba ninguém. Devolve quantas conexões foram fechadas.
     */
    async recheck(): Promise<number> {
      const connections = [...server.hocuspocus.documents.entries()].flatMap(([name, document]) =>
        document.getConnections().map((connection) => ({ name, connection })),
      );
      const closed = await Promise.all(
        connections.map(async ({ name, connection }) => {
          const context = connection.context as Context;
          try {
            const access = await authorize(options, name, context.cookie);
            context.access = access;
            connection.readOnly = access.readOnly;
            return false;
          } catch (error) {
            if (!(error instanceof AccessDenied)) return false;
            // Fecha o socket junto: o web reconecta, é recusado na entrada e avisa a pessoa.
            const event = { code: 4403, reason: 'Forbidden' };
            connection.close(event);
            connection.webSocket.close(event.code, event.reason);
            return true;
          }
        }),
      );
      return closed.filter(Boolean).length;
    },
  };
}
