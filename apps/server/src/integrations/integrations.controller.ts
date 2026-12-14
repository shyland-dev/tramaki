import {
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
  BadRequestException,
} from '@nestjs/common';
import { Session, type UserSession } from '@thallesp/nestjs-better-auth';
import {
  parseIntegrationUrl,
  type IntegrationPreview,
  type IntegrationResult,
  type IntegrationStatus,
} from '@tramaki/shared';
import type { Response } from 'express';
import { userActor } from '../audit/audit.js';
import { AuditService } from '../audit/audit.service.js';
import { WorkspaceAccess } from '../workspaces/workspace-access.service.js';
import { GITHUB_APP, type GitHubApp } from './github-app.js';
import { readState, signState } from './integration-state.js';
import { IntegrationsService } from './integrations.service.js';

/** Cartões ficam 5 min em memória: uma página cheia de links não estoura o limite da API. */
export const PREVIEW_TTL_MS = 5 * 60_000;
const PREVIEW_CACHE_MAX = 1000;

/** Token do segredo que assina o `state` da instalação. */
export const INTEGRATION_SECRET = Symbol('INTEGRATION_SECRET');

/**
 * Integrações do workspace (ADR 0019). Ver: qualquer membro; conectar e desconectar:
 * `workspace:manage` (admin e owner).
 */
@Controller()
export class IntegrationsController {
  constructor(
    private readonly access: WorkspaceAccess,
    private readonly integrations: IntegrationsService,
    private readonly audit: AuditService,
    @Inject(GITHUB_APP) private readonly github: GitHubApp | null,
    @Inject(INTEGRATION_SECRET) private readonly secret: string,
  ) {}

  private readonly previews = new Map<string, { value: IntegrationPreview; expiresAt: number }>();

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

    const installationId = this.github
      ? await this.integrations.externalId(workspaceId, 'github')
      : null;
    let details = null;
    if (this.github && installationId) {
      try {
        details = await this.github.details(installationId, ref);
      } catch {
        // GitHub fora do ar ou limite da API: cartão simples agora, sem guardar no cache.
        return { ...ref, available: false };
      }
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
    await this.access.require(session.user.id, workspaceId, 'staging:read');
    return this.integrations.list(workspaceId, { github: Boolean(this.github) });
  }

  /** Começa a instalação: devolve a URL do GitHub com o `state` assinado. */
  @Post('workspaces/:workspaceId/integrations/github/install')
  async install(
    @Session() session: UserSession,
    @Param('workspaceId') workspaceId: string,
  ): Promise<{ url: string }> {
    await this.access.require(session.user.id, workspaceId, 'workspace:manage');
    const github = this.requireGitHub();
    const state = signState(this.secret, { workspaceId, userId: session.user.id });
    return { url: github.installUrl(state) };
  }

  @Delete('workspaces/:workspaceId/integrations/github')
  @HttpCode(204)
  async disconnect(
    @Session() session: UserSession,
    @Param('workspaceId') workspaceId: string,
  ): Promise<void> {
    await this.access.require(session.user.id, workspaceId, 'workspace:manage');
    this.forgetPreviews(workspaceId);
    if (!(await this.integrations.disconnect(workspaceId, 'github'))) {
      throw new NotFoundException('O GitHub não está conectado a este workspace');
    }
    await this.audit.record({
      workspaceId,
      actor: userActor(session.user),
      action: 'integration.disconnected',
      target: { type: 'integration', id: 'github', label: 'GitHub' },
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
    const state = stateParam ? readState(this.secret, stateParam) : null;
    // Sem state (ex.: a pessoa mudou os repositórios direto no GitHub): só volta para o início.
    if (!state) return res.redirect('/');
    const slug = await this.integrations.workspaceSlug(state.workspaceId);
    if (!slug) return res.redirect('/');
    const back = (result: IntegrationResult) =>
      res.redirect(`/w/${slug}/integrations?github=${result}`);

    if (state.expired) return back('expired');
    if (state.userId !== session.user.id) return back('denied');
    try {
      await this.access.require(session.user.id, state.workspaceId, 'workspace:manage');
    } catch {
      return back('denied');
    }
    const github = this.github;
    if (!github || !installationId || !/^\d+$/.test(installationId) || !code) {
      return back('failed');
    }
    const account = await github.verifyInstallation(code, installationId).catch(() => null);
    if (!account) return back('denied');

    this.forgetPreviews(state.workspaceId);
    await this.integrations.connect({
      workspaceId: state.workspaceId,
      provider: 'github',
      externalId: installationId,
      account,
      userId: session.user.id,
    });
    await this.audit.record({
      workspaceId: state.workspaceId,
      actor: userActor(session.user),
      action: 'integration.connected',
      target: { type: 'integration', id: 'github', label: 'GitHub' },
      data: { account },
    });
    return back('connected');
  }

  /** Conectar ou desconectar muda o que o workspace enxerga: os cartões guardados saem. */
  private forgetPreviews(workspaceId: string): void {
    for (const key of this.previews.keys()) {
      if (key.startsWith(`${workspaceId}|`)) this.previews.delete(key);
    }
  }

  private requireGitHub(): GitHubApp {
    if (!this.github) throw new NotFoundException('O GitHub não está configurado neste servidor');
    return this.github;
  }
}
