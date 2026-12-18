import { Inject, Injectable, Logger, type OnApplicationShutdown } from '@nestjs/common';
import { requireMcpAuth } from '@better-auth/mcp';
import { createMcpHandler, McpServer, type McpHttpHandler } from '@modelcontextprotocol/server';
import { eq, schema, type Db } from '@tramaki/db';
import { DEFAULT_BRAND_NAME, MCP_SCOPES } from '@tramaki/shared';
import { mcpResource, type Auth } from '../auth/auth.js';
import { AuditService } from '../audit/audit.service.js';
import { brandNameOf } from '../branding/branding.service.js';
import { DB } from '../db/db.token.js';
import { WikiService } from '../pages/wiki.service.js';
import { PromotionsService } from '../promotions/promotions.service.js';
import { RevisionsService } from '../revisions/revisions.service.js';
import { SearchService } from '../search/search.service.js';
import { SessionsService } from '../sessions/sessions.service.js';
import { WorkspaceIndexService } from '../workspace-index/workspace-index.service.js';
import { WorkspaceAccess } from '../workspaces/workspace-access.service.js';
import { ConnectedAppsService, hostOf } from './connected-apps.service.js';
import { type Agent, registerTools, type ToolServices } from './mcp-tools.js';
import { AUTH, MCP_RATE_LIMIT } from './mcp.token.js';
import { RateLimiter } from './rate-limiter.js';

/**
 * Servidor MCP (Streamable HTTP, stateless, ADR 0013). O token OAuth é validado pelo
 * `requireMcpAuth` (assinatura, emissor, audiência = /mcp); cada requisição monta um McpServer
 * com as tools dos scopes concedidos, agindo em nome da pessoa dona do token.
 */
@Injectable()
export class McpService implements OnApplicationShutdown {
  /** `undefined` quando o MCP está desligado (PUBLIC_URL sem HTTPS). */
  readonly resource: string | undefined;
  /** Origem pública do app: requisições de browser de outra origem são recusadas. */
  readonly origin: string;
  private readonly handler: McpHttpHandler;
  private readonly protectedFetch: (request: Request) => Promise<Response>;
  private readonly services: ToolServices;
  /** Nome do produto nas instruções; lido a cada pedido, porque o admin pode trocar (ADR 0044). */
  private brand = DEFAULT_BRAND_NAME;
  private readonly limiter: RateLimiter;
  private readonly logger = new Logger('MCP');

  constructor(
    @Inject(AUTH) auth: Auth,
    @Inject(DB) private readonly db: Db,
    access: WorkspaceAccess,
    wiki: WikiService,
    revisions: RevisionsService,
    sessions: SessionsService,
    promotions: PromotionsService,
    index: WorkspaceIndexService,
    audit: AuditService,
    search: SearchService,
    private readonly apps: ConnectedAppsService,
    @Inject(MCP_RATE_LIMIT) rateLimit: number,
  ) {
    this.limiter = new RateLimiter(rateLimit);
    const publicUrl = String(auth.options.baseURL);
    this.resource = mcpResource({ PUBLIC_URL: publicUrl });
    this.origin = new URL(publicUrl).origin;
    this.services = { db, access, wiki, revisions, sessions, promotions, index, audit, search };
    // Modo `auto`: resposta JSON, ou SSE só se uma tool mandar mensagens antes do resultado.
    this.handler = createMcpHandler((ctx) => this.server(ctx.authInfo?.extra?.['agent'] as Agent));
    this.protectedFetch = requireMcpAuth(
      auth,
      async (request, claims) => {
        const userId = String(claims.sub);
        const clientId = String(claims['azp']);
        // O JWT vale até expirar; o consentimento é o que a pessoa revoga na tela de agentes.
        if (!(await this.apps.isConnected(userId, clientId))) return this.revoked();
        const retryAfter = this.limiter.hit(`${userId} ${clientId}`);
        const call = await describeCall(request);
        if (retryAfter > 0) {
          this.logger.warn(`429 ${call} app=${clientId} user=${userId}`);
          return Response.json(
            {
              error: 'rate_limited',
              error_description: 'Muitos pedidos; tente de novo em instantes.',
            },
            { status: 429, headers: { 'Retry-After': String(retryAfter) } },
          );
        }
        // Uma linha por pedido, sem token nem conteúdo: o que foi chamado, por qual app e pessoa.
        this.logger.log(`${call} app=${clientId} user=${userId}`);
        this.brand = await brandNameOf(this.db);
        return this.handler.fetch(request, {
          authInfo: {
            token: '',
            clientId,
            scopes: scopesOf(claims['scope']),
            extra: { agent: await this.agent(userId, clientId, claims['scope']) },
          },
        });
      },
      { resource: this.resource, challengeScopes: Object.keys(MCP_SCOPES) },
    );
  }

  fetch(request: Request): Promise<Response> {
    return this.protectedFetch(request);
  }

  async onApplicationShutdown(): Promise<void> {
    await this.handler.close();
  }

  /** 401 de token revogado: o cliente refaz o OAuth (e a pessoa consente de novo). */
  private revoked(): Response {
    const metadata = `${this.origin}/.well-known/oauth-protected-resource/mcp`;
    return Response.json(
      { error: 'invalid_token', error_description: 'Acesso revogado pela pessoa.' },
      {
        status: 401,
        headers: {
          'WWW-Authenticate': `Bearer error="invalid_token", error_description="Acesso revogado", resource_metadata="${metadata}"`,
        },
      },
    );
  }

  private server(agent: Agent): McpServer {
    const server = new McpServer(
      { name: 'tramaki', version: '0.1.0' },
      {
        instructions:
          `${this.brand} é uma wiki com duas camadas: Staging (rascunho) e Produção (oficial, revisada). ` +
          'Comece por list_workspaces e get_workspace_map. Você escreve só no Staging; para publicar, ' +
          'peça com request_publication e uma pessoa revisa.',
      },
    );
    registerTools(server, agent, this.services);
    return server;
  }

  /** Ator do agente: o nome do app (CIMD) e da pessoa, para a auditoria e as revisões. */
  private async agent(userId: string, clientId: string, scope: unknown): Promise<Agent> {
    const [[person], [client]] = await Promise.all([
      this.db
        .select({ name: schema.user.name })
        .from(schema.user)
        .where(eq(schema.user.id, userId))
        .limit(1),
      this.db
        .select({ name: schema.oauthClient.name })
        .from(schema.oauthClient)
        .where(eq(schema.oauthClient.clientId, clientId))
        .limit(1),
    ]);
    const app = client?.name || hostOf(clientId) || 'Agente';
    return {
      userId,
      actor: { type: 'agent', id: userId, name: `${app} (por ${person?.name ?? 'alguém'})` },
      scopes: new Set(scopesOf(scope)),
    };
  }
}

function scopesOf(scope: unknown): string[] {
  return typeof scope === 'string' ? scope.split(' ').filter(Boolean) : [];
}

/** Método JSON-RPC (e o nome da tool, em tools/call) para o log. */
async function describeCall(request: Request): Promise<string> {
  if (request.method !== 'POST') return request.method;
  try {
    const body = (await request.clone().json()) as {
      method?: unknown;
      params?: { name?: unknown };
    };
    const name = typeof body.params?.name === 'string' ? ` ${body.params.name}` : '';
    return `${String(body.method ?? '?')}${name}`;
  } catch {
    return 'POST';
  }
}
