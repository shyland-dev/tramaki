import { HttpException } from '@nestjs/common';
import type { McpServer } from '@modelcontextprotocol/server';
import { and, eq, isNull, schema, type Db } from '@tramaki/db';
import {
  indexToMarkdown,
  type McpScope,
  type Permission,
  pageCreateSchema,
  promotionCreateSchema,
  mentionGroupId,
  mentionGroupNamed,
} from '@tramaki/shared';
import { fromMarkdown } from '@tramaki/shared/editor/from-markdown';
import { z } from 'zod';
import type { Actor } from '../audit/audit.js';
import type { AuditService } from '../audit/audit.service.js';
import type { WikiService } from '../pages/wiki.service.js';
import type { PromotionsService } from '../promotions/promotions.service.js';
import type { RevisionsService } from '../revisions/revisions.service.js';
import type { SearchService } from '../search/search.service.js';
import type { SessionsService } from '../sessions/sessions.service.js';
import type { WorkspaceIndexService } from '../workspace-index/workspace-index.service.js';
import type { WorkspaceAccess } from '../workspaces/workspace-access.service.js';

/** Quem chama: o agente (cliente OAuth) agindo em nome de uma pessoa, com os scopes concedidos. */
export interface Agent {
  userId: string;
  /** Ator da auditoria: tipo `agent`, id da pessoa, nome "Agente (por Pessoa)". */
  actor: Actor;
  scopes: ReadonlySet<string>;
}

export interface ToolServices {
  db: Db;
  access: WorkspaceAccess;
  wiki: WikiService;
  revisions: RevisionsService;
  sessions: SessionsService;
  promotions: PromotionsService;
  index: WorkspaceIndexService;
  audit: AuditService;
  search: SearchService;
}

type ToolResult = { content: { type: 'text'; text: string }[]; isError?: boolean };

const workspaceArg = z
  .string()
  .min(1)
  .describe('Slug do workspace (veja list_workspaces), ex.: "docs"');
/**
 * `version` do Staging de uma página que ainda não tem conteúdo (nem revisão nem rascunho). É o mesmo
 * token no read_page e no update_page; nunca coincide com o id de uma revisão (UUID) nem de um
 * rascunho (`draft-...`).
 */
export const EMPTY_VERSION = 'empty';

const pageIdArg = z.string().min(1).describe('Id da página (veja get_workspace_map)');
const markdownArg = z
  .string()
  .max(500_000)
  .describe(
    'Conteúdo em Markdown. Use [[Título]] para citar outra página do workspace e @[Nome] para mencionar uma pessoa, que recebe um aviso.',
  );

/**
 * Tools do MCP (ADR 0013). Só entram as tools dos scopes concedidos, e cada uma confere o papel
 * da pessoa no workspace. Regra 3: nenhuma tool escreve na Produção nem aprova promoção; a escrita
 * vira revisão `origin=mcp` no Staging e a publicação é só um pedido.
 */
export function registerTools(server: McpServer, agent: Agent, s: ToolServices): void {
  const has = (scope: McpScope) => agent.scopes.has(scope);

  /**
   * Workspace pelo slug, exigindo a permissão; quem não é membro recebe "não encontrado". Traz o que
   * fica escondido do agente (spaces restritos sem a pessoa dona do token, ADR 0025).
   */
  const workspace = async (slug: string, permission: Permission) => {
    const [row] = await s.db
      .select({ id: schema.workspace.id, slug: schema.workspace.slug })
      .from(schema.workspace)
      .where(eq(schema.workspace.slug, slug))
      .limit(1);
    if (!row) throw new HttpException('Workspace não encontrado', 404);
    const { hiddenSpaces, hiddenPages } = await s.access.scope(agent.userId, row.id, permission);
    /** Página de space restrito vira "não encontrada", como se não existisse. */
    const visiblePage = (pageId: string) => {
      if (hiddenPages.has(pageId)) throw new HttpException('Página não encontrada', 404);
    };
    const visibleSpace = (spaceId: string) => {
      if (hiddenSpaces.has(spaceId)) throw new HttpException('Space não encontrado', 404);
    };
    return { ...row, hiddenSpaces, hiddenPages, visiblePage, visibleSpace };
  };

  if (has('wiki:read')) {
    server.registerTool(
      'list_workspaces',
      {
        title: 'Listar workspaces',
        description: 'Workspaces da pessoa conectada, com o papel dela em cada um.',
        annotations: { readOnlyHint: true },
      },
      () =>
        run(async () => {
          const rows = await s.db
            .select({
              slug: schema.workspace.slug,
              name: schema.workspace.name,
              role: schema.member.role,
            })
            .from(schema.member)
            .innerJoin(schema.workspace, eq(schema.workspace.id, schema.member.workspaceId))
            .where(eq(schema.member.userId, agent.userId))
            .orderBy(schema.workspace.name);
          if (!rows.length) return 'Nenhum workspace.';
          return rows
            .map((row) => `- ${row.name} (slug: ${row.slug}, papel: ${row.role})`)
            .join('\n');
        }),
    );

    server.registerTool(
      'get_workspace_map',
      {
        title: 'Mapa do workspace',
        description:
          'Índice do workspace inteiro em Markdown: spaces, páginas em árvore com id, resumo, assuntos, ' +
          'ligações entre páginas e o que já está publicado. Comece por aqui para entender o contexto.',
        inputSchema: z.object({ workspace: workspaceArg }),
        annotations: { readOnlyHint: true },
      },
      ({ workspace: slug }) =>
        run(async () => {
          const ws = await workspace(slug, 'staging:read');
          const index = await s.index.build(ws.id, ws.hiddenSpaces);
          return indexToMarkdown(
            index,
            (pageId) => `page:${pageId}`,
            (spaceId) => `space:${spaceId}`,
          );
        }),
    );

    server.registerTool(
      'read_page',
      {
        title: 'Ler página',
        description:
          'Conteúdo de uma página em Markdown. `staging` é o rascunho atual (o que está sendo escrito); ' +
          '`production` é a versão oficial, revisada e aprovada. Para editar, guarde o `version` do Staging.',
        inputSchema: z.object({
          workspace: workspaceArg,
          pageId: pageIdArg,
          stage: z.enum(['staging', 'production']).default('staging'),
        }),
        annotations: { readOnlyHint: true },
      },
      ({ workspace: slug, pageId, stage }) =>
        run(async () => {
          if (stage === 'production') {
            const ws = await workspace(slug, 'production:read');
            ws.visiblePage(pageId);
            const view = await s.promotions.published(ws.id, pageId);
            if (!view.revision)
              return `# ${view.page.title}\n\n(Esta página ainda não foi publicada.)`;
            return [
              `# ${view.page.title}`,
              `stage: production · revisão ${view.revision.number} · aprovada por ${view.approvedBy?.name ?? '—'} em ${view.publishedAt}`,
              '',
              view.revision.contentMd,
            ].join('\n');
          }
          const ws = await workspace(slug, 'staging:read');
          ws.visiblePage(pageId);
          const current = await stagingContent(s, ws.id, pageId);
          return [
            `# ${current.page.title}`,
            `stage: staging · version: ${current.version}${current.liveSession ? ' · sessão ao vivo aberta (só leitura para agentes)' : ''}`,
            '',
            current.contentMd || '(Página vazia.)',
          ].join('\n');
        }),
    );

    server.registerTool(
      'search_pages',
      {
        title: 'Buscar páginas',
        description:
          'Busca no workspace. mode "text" (padrão): por palavras no título e no conteúdo, sem ' +
          'diferenciar acentos ("instal" acha "instalação"), até 20 páginas. mode "semantic": por ' +
          'significado, com perguntas em linguagem natural ("como peço férias?"), até 10 páginas da ' +
          'mais parecida para a menos. Devolve o id e um trecho de cada página.',
        inputSchema: z.object({
          workspace: workspaceArg,
          query: z.string().min(2).max(200),
          stage: z.enum(['staging', 'production']).default('staging'),
          mode: z.enum(['text', 'semantic']).default('text'),
        }),
        annotations: { readOnlyHint: true },
      },
      ({ workspace: slug, query, stage, mode }) =>
        run(async () => {
          const ws = await workspace(
            slug,
            stage === 'production' ? 'production:read' : 'staging:read',
          );
          const hits =
            mode === 'semantic'
              ? await s.search.semantic(ws.id, query, stage, ws.hiddenSpaces)
              : await s.search.search(ws.id, query, stage, ws.hiddenSpaces);
          if (!hits.length) return 'Nada encontrado.';
          return hits
            .map(
              (hit) =>
                `- ${hit.title} (id: ${hit.pageId})${hit.snippet ? `\n  ${hit.snippet}` : ''}`,
            )
            .join('\n');
        }),
    );

    server.registerTool(
      'list_revisions',
      {
        title: 'Histórico da página',
        description:
          'Revisões imutáveis da página, da mais nova para a mais antiga: número, origem (session, ' +
          'manual, mcp), autor e data.',
        inputSchema: z.object({ workspace: workspaceArg, pageId: pageIdArg }),
        annotations: { readOnlyHint: true },
      },
      ({ workspace: slug, pageId }) =>
        run(async () => {
          const ws = await workspace(slug, 'staging:read');
          ws.visiblePage(pageId);
          await s.wiki.getPage(ws.id, pageId);
          const revisions = await s.revisions.list(ws.id, pageId);
          if (!revisions.length) return 'A página ainda não tem revisões.';
          return revisions
            .map(
              (rev) =>
                `- revisão ${rev.number} · ${rev.origin} · ${rev.author?.name ?? '—'} · ${rev.createdAt} (id: ${rev.id})`,
            )
            .join('\n');
        }),
    );
  }

  if (has('wiki:draft')) {
    server.registerTool(
      'create_page',
      {
        title: 'Criar página',
        description:
          'Cria uma página no Staging de um space, com o conteúdo em Markdown. Nada vai para a Produção: ' +
          'para publicar, use request_publication.',
        inputSchema: z.object({
          workspace: workspaceArg,
          spaceId: z.string().min(1).describe('Id do space (veja get_workspace_map)'),
          title: z.string().min(1).max(200),
          parentId: z.string().min(1).optional().describe('Página mãe (opcional)'),
          markdown: markdownArg,
        }),
      },
      ({ workspace: slug, spaceId, title, parentId, markdown }) =>
        run(async () => {
          const ws = await workspace(slug, 'staging:write');
          ws.visibleSpace(spaceId);
          const input = pageCreateSchema.parse({ title, parentId: parentId ?? null });
          const content = await toDocument(s, ws.id, spaceId, markdown, ws.hiddenPages);
          const created = await s.wiki.createPage(ws.id, spaceId, agent.userId, input);
          await s.audit.record({
            workspaceId: ws.id,
            actor: agent.actor,
            action: 'page.created',
            target: { type: 'page', id: created.id, label: created.title },
            pageId: created.id,
            data: { spaceId, parentTitle: null },
          });
          const saved = await s.revisions.create({
            workspaceId: ws.id,
            pageId: created.id,
            actor: agent.actor,
            origin: 'mcp',
            content,
            baseRevisionId: null,
          });
          return `Página criada no Staging: ${created.title} (id: ${created.id}, version: ${saved.id}).`;
        }),
    );

    server.registerTool(
      'update_page',
      {
        title: 'Editar página no Staging',
        description:
          'Substitui o conteúdo da página no Staging pelo Markdown enviado. Passe o `version` lido em ' +
          'read_page: se alguém mudou a página depois, a edição é recusada e você deve ler de novo. ' +
          'Com uma sessão ao vivo aberta (pessoas editando), a edição também é recusada.',
        inputSchema: z.object({
          workspace: workspaceArg,
          pageId: pageIdArg,
          version: z.string().min(1).describe('O `version` do Staging lido em read_page'),
          markdown: markdownArg,
        }),
      },
      ({ workspace: slug, pageId, version, markdown }) =>
        run(async () => {
          const ws = await workspace(slug, 'staging:write');
          ws.visiblePage(pageId);
          const current = await stagingContent(s, ws.id, pageId);
          if (current.liveSession)
            throw new HttpException(
              'A página está numa sessão ao vivo: pessoas estão editando agora. Tente mais tarde.',
              409,
            );
          if (current.version !== version)
            throw new HttpException(
              `A página mudou desde a sua leitura (version enviada: ${version}; version atual: ${current.version}). Leia de novo com read_page.`,
              409,
            );
          // A trava de verdade é a do RevisionsService (select ... for update): se outra escrita criou
          // uma revisão depois da leitura acima, a gravação é recusada com stale_revision.
          const saved = await s.revisions
            .create({
              workspaceId: ws.id,
              pageId,
              actor: agent.actor,
              origin: 'mcp',
              content: await toDocument(s, ws.id, current.page.spaceId, markdown, ws.hiddenPages),
              baseRevisionId: current.headRevisionId,
            })
            .catch((error: unknown) => {
              const latest = staleLatest(error);
              if (!latest) throw error;
              throw new HttpException(
                `A página mudou desde a sua leitura (version enviada: ${version}; version atual: ${latest}). Leia de novo com read_page.`,
                409,
              );
            });
          return `Staging atualizado: revisão ${saved.number} (version: ${saved.id}).`;
        }),
    );
  }

  if (has('promotion:request')) {
    server.registerTool(
      'request_publication',
      {
        title: 'Pedir publicação',
        description:
          'Abre um pedido para publicar o Staging atual da página na Produção. Uma pessoa com papel de ' +
          'reviewer revisa e aprova ou recusa; agentes nunca aprovam.',
        inputSchema: z.object({
          workspace: workspaceArg,
          pageId: pageIdArg,
          message: z.string().max(2000).optional().describe('O que mudou e por quê'),
        }),
      },
      ({ workspace: slug, pageId, message }) =>
        run(async () => {
          const ws = await workspace(slug, 'promotion:request');
          ws.visiblePage(pageId);
          const input = promotionCreateSchema.parse({ message });
          const request = await s.promotions.request(ws.id, pageId, agent.actor, input.message);
          return `Pedido de publicação aberto (id: ${request.id}). Aguarde a revisão de uma pessoa.`;
        }),
    );
  }
}

/**
 * Staging atual: o rascunho da sessão mais recente, se for mais novo que a última revisão
 * (ADR 0008), senão a revisão. `version` identifica esse conteúdo para a edição otimista.
 */
export async function stagingContent(s: ToolServices, workspaceId: string, pageId: string) {
  const page = await s.wiki.getPage(workspaceId, pageId);
  const [head, draft, live] = await Promise.all([
    s.revisions.get(workspaceId, pageId, null),
    s.sessions.draft(workspaceId, pageId),
    s.sessions.current(workspaceId, pageId),
  ]);
  const draftIsNewer =
    draft && (!head || Date.parse(draft.updatedAt) >= Date.parse(head.createdAt));
  return {
    page,
    headRevisionId: head?.id ?? null,
    // Sessão recém-aberta ainda pode não ter rascunho: a sessão aberta é que conta.
    liveSession: live !== null,
    version: draftIsNewer ? `draft-${draft.sessionId}` : (head?.id ?? EMPTY_VERSION),
    contentMd: draftIsNewer ? draft.contentMd : (head?.contentMd ?? ''),
  };
}

/** Markdown → documento do editor, ligando `[[Título]]` às páginas e `@[Nome]` a quem vê o space. */
async function toDocument(
  s: ToolServices,
  workspaceId: string,
  spaceId: string,
  markdown: string,
  hiddenPages: ReadonlySet<string>,
) {
  const pages = await s.db
    .select({ id: schema.page.id, title: schema.page.title })
    .from(schema.page)
    .where(and(eq(schema.page.workspaceId, workspaceId), isNull(schema.page.deletedAt)));
  // Páginas de spaces restritos que o agente não vê não viram link (não revela que existem).
  const byTitle = new Map(
    pages
      .filter((page) => !hiddenPages.has(page.id))
      .map((page) => [page.title.toLowerCase(), page.id]),
  );
  const people = await s.wiki.spacePeople(workspaceId, spaceId);
  // Nome repetido é ambíguo: fica como texto, para não avisar a pessoa errada.
  const personByName = (name: string) => {
    const found = people.filter((person) => person.name.toLowerCase() === name.toLowerCase());
    if (found.length) return found.length === 1 ? found[0]!.id : null;
    const group = mentionGroupNamed(name);
    return group && mentionGroupId(group);
  };
  try {
    return fromMarkdown(
      markdown,
      (title) => byTitle.get(title.toLowerCase()) ?? null,
      personByName,
    );
  } catch {
    throw new HttpException('O Markdown tem uma estrutura que o editor não aceita.', 400);
  }
}

/** Erros de domínio (404, 403, 409...) voltam como erro da tool, com a mensagem para o agente. */
async function run(work: () => Promise<string>): Promise<ToolResult> {
  try {
    return { content: [{ type: 'text', text: await work() }] };
  } catch (error) {
    if (error instanceof HttpException)
      return { content: [{ type: 'text', text: message(error) }], isError: true };
    if (error instanceof z.ZodError)
      return {
        content: [{ type: 'text', text: error.issues.map((issue) => issue.message).join('; ') }],
        isError: true,
      };
    throw error;
  }
}

/** Id da revisão atual quando o erro é o conflito de revisão (stale_revision) do RevisionsService. */
function staleLatest(error: unknown): string | null {
  if (!(error instanceof HttpException)) return null;
  const body = error.getResponse() as { code?: unknown; latest?: { id?: unknown } };
  return body?.code === 'stale_revision' && typeof body.latest?.id === 'string'
    ? body.latest.id
    : null;
}

function message(error: HttpException): string {
  const body = error.getResponse();
  if (typeof body === 'string') return body;
  const text = (body as { message?: unknown }).message;
  return Array.isArray(text) ? text.join('; ') : String(text ?? error.message);
}
