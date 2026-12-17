import {
  BadRequestException,
  Controller,
  Delete,
  Get,
  HttpCode,
  Inject,
  NotFoundException,
  Param,
  Post,
  Query,
  Res,
} from '@nestjs/common';
import { Session, type UserSession } from '@thallesp/nestjs-better-auth';
import {
  INTEGRATION_LABELS,
  INTEGRATION_PROVIDERS,
  parseIntegrationUrl,
  type IntegrationDetails,
  type IntegrationPreview,
  type IntegrationProvider,
  type IntegrationRef,
  type IntegrationResult,
  type IntegrationStatus,
} from '@tramaki/shared';
import type { Response } from 'express';
import { InstanceConfig } from '../admin/instance-config.js';
import { userActor } from '../audit/audit.js';
import { AuditService } from '../audit/audit.service.js';
import { WorkspaceAccess } from '../workspaces/workspace-access.service.js';
import type { Bitbucket } from './bitbucket.js';
import type { GitHubApp } from './github-app.js';
import { readState, signState } from './integration-state.js';
import { IntegrationsService } from './integrations.service.js';
import type { Jira } from './jira.js';
import type { OAuthIntegration } from './oauth.js';
import { OAuthTokens } from './oauth-tokens.js';
import { tokenKey } from './token-crypto.js';

/** Cartões ficam 5 min em memória: uma página cheia de links não estoura o limite da API. */
export const PREVIEW_TTL_MS = 5 * 60_000;
const PREVIEW_CACHE_MAX = 1000;

/** Token do segredo que assina o `state` da conexão e deriva a chave dos refresh tokens. */
export const INTEGRATION_SECRET = Symbol('INTEGRATION_SECRET');

/**
 * Integrações do workspace (ADR 0019). Ver: qualquer membro; conectar e desconectar:
 * `workspace:manage` (admin e owner).
 */
@Controller()
export class IntegrationsController {
  private readonly previews = new Map<string, { value: IntegrationPreview; expiresAt: number }>();
  private readonly tokens: OAuthTokens;

  constructor(
    private readonly access: WorkspaceAccess,
    private readonly integrations: IntegrationsService,
    private readonly audit: AuditService,
    private readonly config: InstanceConfig,
    @Inject(INTEGRATION_SECRET) private readonly secret: string,
  ) {
    this.tokens = new OAuthTokens(integrations, tokenKey(secret));
  }

  // Lidos a cada uso: salvar no /admin troca os clientes sem reiniciar.
  private get github(): GitHubApp | null {
    return this.config.clients.github;
  }

  private get jira(): Jira | null {
    return this.config.clients.jira;
  }

  private get bitbucket(): Bitbucket | null {
    return this.config.clients.bitbucket;
  }

  /**
   * Cartão de um link vivo. Só aceita URLs que casam com os padrões dos provedores e só chama a
   * API oficial deles (nunca busca uma URL qualquer). Sem conexão ou sem acesso: `available` false.
   */
  @Get('workspaces/:workspaceId/integrations/preview')
  async preview(
    @Session() session: UserSession,
    @Param('workspaceId') workspaceId: string,
    @Query('url') url: string | undefined,
  ): Promise<IntegrationPreview> {
    await this.access.require(session.user.id, workspaceId, 'production:read');
    const ref = url ? parseIntegrationUrl(url) : null;
    if (!ref) throw new BadRequestException('Link de issue ou PR não reconhecido');
    const key = `${workspaceId}|${ref.url}`;
    const cached = this.previews.get(key);
    if (cached && cached.expiresAt > Date.now()) return cached.value;

    let details: IntegrationDetails | null;
    try {
      details = await this.details(workspaceId, ref);
    } catch {
      // Provedor fora do ar ou limite da API: cartão simples agora, sem guardar no cache.
      return { ...ref, available: false };
    }
    const value: IntegrationPreview = details
      ? { ...ref, available: true, ...details }
      : { ...ref, available: false };
    if (this.previews.size >= PREVIEW_CACHE_MAX) {
      this.previews.delete(this.previews.keys().next().value!);
    }
    this.previews.set(key, { value, expiresAt: Date.now() + PREVIEW_TTL_MS });
    return value;
  }

  @Get('workspaces/:workspaceId/integrations')
  async list(
    @Session() session: UserSession,
    @Param('workspaceId') workspaceId: string,
  ): Promise<IntegrationStatus[]> {
    await this.access.require(session.user.id, workspaceId, 'production:read');
    return this.integrations.list(workspaceId, {
      github: Boolean(this.github),
      jira: Boolean(this.jira),
      bitbucket: Boolean(this.bitbucket),
    });
  }

  /** Começa a conexão: devolve a URL do provedor com o `state` assinado. */
  @Post('workspaces/:workspaceId/integrations/:provider/install')
  async install(
    @Session() session: UserSession,
    @Param('workspaceId') workspaceId: string,
    @Param('provider') providerParam: string,
  ): Promise<{ url: string }> {
    await this.access.require(session.user.id, workspaceId, 'workspace:manage');
    const provider = this.provider(providerParam);
    const state = signState(this.secret, { workspaceId, userId: session.user.id });
    if (provider === 'github' && this.github) return { url: this.github.installUrl(state) };
    const oauth = this.oauth(provider);
    if (oauth) return { url: oauth.authorizeUrl(state) };
    throw new NotFoundException(`O ${INTEGRATION_LABELS[provider]} não está configurado aqui`);
  }

  @Delete('workspaces/:workspaceId/integrations/:provider')
  @HttpCode(204)
  async disconnect(
    @Session() session: UserSession,
    @Param('workspaceId') workspaceId: string,
    @Param('provider') providerParam: string,
  ): Promise<void> {
    await this.access.require(session.user.id, workspaceId, 'workspace:manage');
    const provider = this.provider(providerParam);
    this.forget(workspaceId);
    if (!(await this.integrations.disconnect(workspaceId, provider))) {
      throw new NotFoundException(`O ${INTEGRATION_LABELS[provider]} não está conectado`);
    }
    await this.audit.record({
      workspaceId,
      actor: userActor(session.user),
      action: 'integration.disconnected',
      target: { type: 'integration', id: provider, label: INTEGRATION_LABELS[provider] },
    });
  }

  /**
   * Volta do GitHub depois da instalação (a "Setup URL" do app). Confere o `state`, a pessoa, o
   * papel dela e que ela tem acesso à instalação; então liga e volta para a aba Integrações.
   */
  @Get('integrations/github/setup')
  async setup(
    @Session() session: UserSession,
    @Query('installation_id') installationId: string | undefined,
    @Query('state') stateParam: string | undefined,
    @Query('code') code: string | undefined,
    @Res() res: Response,
  ): Promise<void> {
    await this.finish(session, 'github', stateParam, res, async () => {
      const github = this.github;
      if (!github || !installationId || !/^\d+$/.test(installationId) || !code) return 'failed';
      const account = await github.verifyInstallation(code, installationId).catch(() => null);
      return account ? { externalId: installationId, account } : 'denied';
    });
  }

  /**
   * Volta do consentimento OAuth (Jira: o site escolhido; Bitbucket: a conta): troca o `code` e
   * guarda a ligação com o refresh token criptografado.
   */
  @Get('integrations/:provider/callback')
  async oauthCallback(
    @Session() session: UserSession,
    @Param('provider') providerParam: string,
    @Query('state') stateParam: string | undefined,
    @Query('code') code: string | undefined,
    @Query('error') error: string | undefined,
    @Res() res: Response,
  ): Promise<void> {
    const provider = this.provider(providerParam);
    if (provider === 'github') throw new NotFoundException('Integração desconhecida');
    await this.finish(session, provider, stateParam, res, async () => {
      if (error) return 'denied';
      const oauth = this.oauth(provider);
      if (!oauth || !code) return 'failed';
      const connection = await oauth.connect(code).catch(() => null);
      if (!connection) return 'failed';
      return {
        externalId: connection.externalId,
        account: connection.account,
        secret: this.tokens.sealed(connection.refreshToken),
      };
    });
  }

  /**
   * Parte comum das voltas: confere o `state`, a pessoa e o papel dela, roda a troca do provedor
   * e guarda a ligação. Sempre termina na aba Integrações com `?<provedor>=<resultado>`.
   */
  private async finish(
    session: UserSession,
    provider: IntegrationProvider,
    stateParam: string | undefined,
    res: Response,
    exchange: () => Promise<
      IntegrationResult | { externalId: string; account: string; secret?: string }
    >,
  ): Promise<void> {
    const state = stateParam ? readState(this.secret, stateParam) : null;
    // Sem state (ex.: a pessoa mudou os repositórios direto no GitHub): só volta para o início.
    if (!state) return res.redirect('/');
    const slug = await this.integrations.workspaceSlug(state.workspaceId);
    if (!slug) return res.redirect('/');
    const back = (result: IntegrationResult) =>
      res.redirect(`/w/${slug}/integrations?${provider}=${result}`);

    if (state.expired) return back('expired');
    if (state.userId !== session.user.id) return back('denied');
    try {
      await this.access.require(session.user.id, state.workspaceId, 'workspace:manage');
    } catch {
      return back('denied');
    }
    const result = await exchange();
    if (typeof result === 'string') return back(result);

    this.forget(state.workspaceId);
    await this.integrations.connect({
      workspaceId: state.workspaceId,
      provider,
      ...result,
      userId: session.user.id,
    });
    await this.audit.record({
      workspaceId: state.workspaceId,
      actor: userActor(session.user),
      action: 'integration.connected',
      target: { type: 'integration', id: provider, label: INTEGRATION_LABELS[provider] },
      data: { account: result.account },
    });
    return back('connected');
  }

  /** Detalhes pela API do provedor; null sem conexão, sem acesso ou em outro site. */
  private async details(
    workspaceId: string,
    ref: IntegrationRef,
  ): Promise<IntegrationDetails | null> {
    if (ref.provider === 'github') {
      if (!this.github) return null;
      const connection = await this.integrations.connection(workspaceId, 'github');
      return connection ? this.github.details(connection.externalId, ref) : null;
    }
    if (ref.provider === 'bitbucket') {
      if (!this.bitbucket) return null;
      if (!(await this.integrations.connection(workspaceId, 'bitbucket'))) return null;
      const token = await this.tokens.get(workspaceId, 'bitbucket', this.bitbucket);
      return token ? this.bitbucket.details(token, ref) : null;
    }
    if (!this.jira) return null;
    const connection = await this.integrations.connection(workspaceId, 'jira');
    // Só o site conectado: issue de outro site do Jira fica como link simples.
    if (!connection || connection.account !== ref.site) return null;
    const token = await this.tokens.get(workspaceId, 'jira', this.jira);
    return token ? this.jira.details(token, connection.externalId, ref) : null;
  }

  /** Cliente OAuth do provedor (Jira, Bitbucket), se o servidor tem o app configurado. */
  private oauth(provider: IntegrationProvider): OAuthIntegration | null {
    if (provider === 'jira') return this.jira;
    if (provider === 'bitbucket') return this.bitbucket;
    return null;
  }

  /** Conectar ou desconectar muda o que o workspace enxerga: cartões e tokens guardados saem. */
  private forget(workspaceId: string): void {
    this.tokens.forget(workspaceId);
    for (const key of this.previews.keys()) {
      if (key.startsWith(`${workspaceId}|`)) this.previews.delete(key);
    }
  }

  private provider(value: string): IntegrationProvider {
    if (!(INTEGRATION_PROVIDERS as readonly string[]).includes(value)) {
      throw new NotFoundException('Integração desconhecida');
    }
    return value as IntegrationProvider;
  }
}
