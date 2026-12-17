import { Injectable, inject } from '@angular/core';
import type {
  AttachmentInfo,
  BlameView,
  ActivityQuery,
  CollabSession,
  StagingDraft,
  TrashItem,
  AuditEvent,
  IntegrationPreview,
  IntegrationProvider,
  IntegrationStatus,
  PageCreate,
  NotionImportResult,
  PageImport,
  PageNode,
  PageMarks,
  PageMarksInput,
  PageReview,
  PagePublicLink,
  PublicLinks,
  SharedPage,
  Shortcuts,
  WebhookCreate,
  WebhookList,
  WebhookUpdate,
  PageReviewInput,
  PageTemplate,
  TemplateCreate,
  Revision,
  RevisionCreate,
  RevisionDiff,
  SessionDiff,
  ProductionView,
  PromotionCreate,
  PromotionDecision,
  PromotionDetail,
  PromotionRequest,
  PromotionStatus,
  PublishedPage,
  RevisionSummary,
  Space,
  SpaceAccess,
  SpaceAccessSettings,
  SpaceCreate,
  SpaceUpdate,
  SpacePerson,
  SsoProviderCreate,
  SsoProviderView,
  WorkspaceIndex,
  RestrictablePermission,
  RestrictableRole,
  RoleRestrictions,
  GitProvider,
  GitPublishing,
  GitRepositoryOption,
  GitTargetSettings,
  CommentCreate,
  CommentThread,
} from '@tramaki/shared';
import { genericError } from '../auth/auth-errors';
import { currentMessages } from '../i18n/i18n';
import { OfflineStore, offlineKeys } from '../offline/offline-store';
import type { Result } from './workspace.service';

/** Staging de uma página: revisão mais recente, rascunho, o que está publicado e o pedido aberto. */
export interface StagingView {
  page: PageNode;
  revision: Revision | null;
  draft: StagingDraft | null;
  production: RevisionSummary | null;
  promotion: PromotionRequest | null;
}

const commentsOf = (workspaceId: string, pageId: string) =>
  `${base(workspaceId)}/pages/${encodeURIComponent(pageId)}/comments`;

/** Cliente da API de spaces e páginas (/api/workspaces/:workspaceId/...). */
@Injectable({ providedIn: 'root' })
export class WikiService {
  private readonly offline = inject(OfflineStore);

  /** Integrações do workspace (ADR 0019). */
  integrations(workspaceId: string): Promise<Result<IntegrationStatus[]>> {
    return call(`${base(workspaceId)}/integrations`);
  }

  /** URL do provedor para instalar o app ou autorizar (com o `state` assinado pelo server). */
  startIntegration(
    workspaceId: string,
    provider: IntegrationProvider,
  ): Promise<Result<{ url: string }>> {
    return call(`${base(workspaceId)}/integrations/${provider}/install`, 'POST', {});
  }

  /** Detalhes de uma issue/PR para o cartão de link vivo (cacheado no server). */
  integrationPreview(workspaceId: string, url: string): Promise<Result<IntegrationPreview>> {
    return call(`${base(workspaceId)}/integrations/preview?url=${encodeURIComponent(url)}`);
  }

  disconnectIntegration(workspaceId: string, provider: IntegrationProvider): Promise<Result<null>> {
    return call(`${base(workspaceId)}/integrations/${provider}`, 'DELETE');
  }

  /** Provedores de SSO do workspace (ADR 0026); só para quem gerencia o workspace. */
  /** Envio do Publicado para o Git (ADR 0032). `scope`: id do space ou `workspace`. */
  gitPublishing(workspaceId: string): Promise<Result<GitPublishing>> {
    return call(`${base(workspaceId)}/git`);
  }

  gitRepositories(
    workspaceId: string,
    provider: GitProvider,
  ): Promise<Result<GitRepositoryOption[]>> {
    return call(`${base(workspaceId)}/git/repositories/${provider}`);
  }

  saveGitTarget(
    workspaceId: string,
    scope: string,
    input: GitTargetSettings,
  ): Promise<Result<GitPublishing>> {
    return call(`${base(workspaceId)}/git/targets/${encodeURIComponent(scope)}`, 'PUT', input);
  }

  removeGitTarget(workspaceId: string, scope: string): Promise<Result<GitPublishing>> {
    return call(`${base(workspaceId)}/git/targets/${encodeURIComponent(scope)}`, 'DELETE');
  }

  syncGitTarget(workspaceId: string, scope: string): Promise<Result<GitPublishing>> {
    return call(`${base(workspaceId)}/git/targets/${encodeURIComponent(scope)}/sync`, 'POST');
  }

  /** Avisos externos (ADR 0042); só para quem gerencia o workspace. */
  webhooks(workspaceId: string): Promise<Result<WebhookList>> {
    return call(`${base(workspaceId)}/webhooks`);
  }

  createWebhook(workspaceId: string, input: WebhookCreate): Promise<Result<WebhookList>> {
    return call(`${base(workspaceId)}/webhooks`, 'POST', input);
  }

  updateWebhook(
    workspaceId: string,
    id: string,
    input: WebhookUpdate,
  ): Promise<Result<WebhookList>> {
    return call(`${base(workspaceId)}/webhooks/${encodeURIComponent(id)}`, 'PUT', input);
  }

  removeWebhook(workspaceId: string, id: string): Promise<Result<WebhookList>> {
    return call(`${base(workspaceId)}/webhooks/${encodeURIComponent(id)}`, 'DELETE');
  }

  testWebhook(workspaceId: string, id: string): Promise<Result<WebhookList>> {
    return call(`${base(workspaceId)}/webhooks/${encodeURIComponent(id)}/test`, 'POST');
  }

  /** Permissões tiradas de cada papel (ADR 0031). */
  roleRestrictions(workspaceId: string): Promise<Result<RoleRestrictions>> {
    return call(`${base(workspaceId)}/roles`);
  }

  setRolePermission(
    workspaceId: string,
    input: { role: RestrictableRole; permission: RestrictablePermission; allowed: boolean },
  ): Promise<Result<RoleRestrictions>> {
    return call(`${base(workspaceId)}/roles`, 'PUT', input);
  }

  ssoProviders(workspaceId: string): Promise<Result<SsoProviderView[]>> {
    return call(`${base(workspaceId)}/sso/providers`);
  }

  createSsoProvider(
    workspaceId: string,
    input: SsoProviderCreate,
  ): Promise<Result<{ providerId: string }>> {
    return call(`${base(workspaceId)}/sso/providers`, 'POST', input);
  }

  verifySsoProvider(workspaceId: string, providerId: string): Promise<Result<{ verified: true }>> {
    const id = encodeURIComponent(providerId);
    return call(`${base(workspaceId)}/sso/providers/${id}/verify`, 'POST', {});
  }

  deleteSsoProvider(workspaceId: string, providerId: string): Promise<Result<null>> {
    return call(`${base(workspaceId)}/sso/providers/${encodeURIComponent(providerId)}`, 'DELETE');
  }

  listSpaces(workspaceId: string): Promise<Result<Space[]>> {
    return call(`${base(workspaceId)}/spaces`);
  }

  createSpace(workspaceId: string, input: SpaceCreate): Promise<Result<Space>> {
    return call(`${base(workspaceId)}/spaces`, 'POST', input);
  }

  /** Nome e descrição do space; o endereço (slug) não muda. */
  updateSpace(workspaceId: string, spaceId: string, input: SpaceUpdate): Promise<Result<Space>> {
    return call(`${base(workspaceId)}/spaces/${encodeURIComponent(spaceId)}`, 'PATCH', input);
  }

  /** Quem acessa o space (ADR 0025); só para quem gerencia o workspace. */
  /** Quem vê o space: sugestões do `@` no editor (ADR 0028). */
  spacePeople(workspaceId: string, spaceId: string): Promise<Result<SpacePerson[]>> {
    return call(`${base(workspaceId)}/spaces/${encodeURIComponent(spaceId)}/people`);
  }

  spaceAccess(workspaceId: string, spaceId: string): Promise<Result<SpaceAccess>> {
    return call(`${base(workspaceId)}/spaces/${encodeURIComponent(spaceId)}/access`);
  }

  /** Resposta ao convite para um space restrito (ADR 0028). */
  answerSpaceInvitation(id: string, accept: boolean): Promise<Result<null>> {
    const action = accept ? 'accept' : 'reject';
    return call(`/api/me/space-invitations/${encodeURIComponent(id)}/${action}`, 'POST');
  }

  setSpaceAccess(
    workspaceId: string,
    spaceId: string,
    input: SpaceAccessSettings,
  ): Promise<Result<SpaceAccess>> {
    return call(`${base(workspaceId)}/spaces/${encodeURIComponent(spaceId)}/access`, 'PUT', input);
  }

  listPages(workspaceId: string, spaceId: string): Promise<Result<PageNode[]>> {
    return call(`${base(workspaceId)}/spaces/${encodeURIComponent(spaceId)}/pages`);
  }

  /** Todas as páginas do workspace (para sugerir links e achar links quebrados). */
  listAllPages(workspaceId: string): Promise<Result<PageNode[]>> {
    return this.withOffline(offlineKeys.pages(workspaceId), call(`${base(workspaceId)}/pages`));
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

  /** Importa arquivos .md como páginas do Staging do space (#128). */
  importPages(
    workspaceId: string,
    spaceId: string,
    input: PageImport,
  ): Promise<Result<PageNode[]>> {
    return call(`${base(workspaceId)}/spaces/${encodeURIComponent(spaceId)}/import`, 'POST', input);
  }

  /** Import do Notion (ADR 0022): envia o .zip do export como está. */
  async importNotion(
    workspaceId: string,
    spaceId: string,
    zip: Blob,
  ): Promise<Result<NotionImportResult>> {
    try {
      const response = await fetch(
        `${base(workspaceId)}/spaces/${encodeURIComponent(spaceId)}/import/notion`,
        { method: 'POST', headers: { 'Content-Type': 'application/zip' }, body: zip },
      );
      const payload = (await response.json().catch(() => null)) as unknown;
      if (response.ok) return { data: payload as NotionImportResult };
      return { error: serverMessage(response.status, payload), status: response.status };
    } catch {
      return { error: offlineError() };
    }
  }

  /** Envia uma imagem ou um arquivo para a página (ADR 0033). */
  async uploadAttachment(
    workspaceId: string,
    pageId: string,
    file: File,
  ): Promise<Result<AttachmentInfo>> {
    try {
      const response = await fetch(
        `${base(workspaceId)}/pages/${encodeURIComponent(pageId)}/attachments?name=${encodeURIComponent(file.name)}`,
        { method: 'POST', headers: { 'Content-Type': 'application/octet-stream' }, body: file },
      );
      const payload = (await response.json().catch(() => null)) as unknown;
      if (response.ok) return { data: payload as AttachmentInfo };
      return { error: serverMessage(response.status, payload), status: response.status };
    } catch {
      return { error: offlineError() };
    }
  }

  /** Exclui o space e todas as páginas dele (só admin e dono). */
  deleteSpace(workspaceId: string, spaceId: string): Promise<Result<null>> {
    return call(`${base(workspaceId)}/spaces/${encodeURIComponent(spaceId)}`, 'DELETE');
  }

  /** Páginas e spaces excluídos que a pessoa pode restaurar (ADR 0034). */
  trash(workspaceId: string): Promise<Result<TrashItem[]>> {
    return call(`${base(workspaceId)}/trash`);
  }

  restore(workspaceId: string, type: TrashItem['type'], id: string): Promise<Result<unknown>> {
    return call(`${base(workspaceId)}/trash/${type}s/${encodeURIComponent(id)}/restore`, 'POST');
  }

  /** Conversas da página (ADR 0036), abertas e resolvidas. */
  comments(workspaceId: string, pageId: string): Promise<Result<CommentThread[]>> {
    return call(commentsOf(workspaceId, pageId));
  }

  comment(
    workspaceId: string,
    pageId: string,
    input: CommentCreate,
  ): Promise<Result<CommentThread>> {
    return call(commentsOf(workspaceId, pageId), 'POST', input);
  }

  replyComment(
    workspaceId: string,
    pageId: string,
    threadId: string,
    body: string,
  ): Promise<Result<CommentThread>> {
    return call(
      `${commentsOf(workspaceId, pageId)}/${encodeURIComponent(threadId)}/replies`,
      'POST',
      {
        body,
      },
    );
  }

  resolveComment(
    workspaceId: string,
    pageId: string,
    threadId: string,
    resolved: boolean,
  ): Promise<Result<CommentThread>> {
    return call(
      `${commentsOf(workspaceId, pageId)}/${encodeURIComponent(threadId)}/resolved`,
      'PUT',
      {
        resolved,
      },
    );
  }

  deleteComment(workspaceId: string, pageId: string, commentId: string): Promise<Result<null>> {
    return call(
      `${commentsOf(workspaceId, pageId)}/messages/${encodeURIComponent(commentId)}`,
      'DELETE',
    );
  }

  createPage(workspaceId: string, spaceId: string, input: PageCreate): Promise<Result<PageNode>> {
    return call(`${base(workspaceId)}/spaces/${encodeURIComponent(spaceId)}/pages`, 'POST', input);
  }

  /** Modelos salvos no workspace (ADR 0038); os do app vêm de `builtinTemplates`. */
  templates(workspaceId: string): Promise<Result<PageTemplate[]>> {
    return call(`${base(workspaceId)}/templates`);
  }

  createTemplate(workspaceId: string, input: TemplateCreate): Promise<Result<PageTemplate>> {
    return call(`${base(workspaceId)}/templates`, 'POST', input);
  }

  deleteTemplate(workspaceId: string, templateId: string): Promise<Result<null>> {
    return call(`${base(workspaceId)}/templates/${encodeURIComponent(templateId)}`, 'DELETE');
  }

  /** Responsável e prazo de revisão (ADR 0039); null = a página não tem. */
  review(workspaceId: string, pageId: string): Promise<Result<{ review: PageReview | null }>> {
    return call(`${base(workspaceId)}/pages/${encodeURIComponent(pageId)}/review`);
  }

  setReview(
    workspaceId: string,
    pageId: string,
    input: PageReviewInput,
  ): Promise<Result<{ review: PageReview | null }>> {
    return call(`${base(workspaceId)}/pages/${encodeURIComponent(pageId)}/review`, 'PUT', input);
  }

  /** Links públicos do workspace (ADR 0041), para o admin. */
  publicLinks(workspaceId: string): Promise<Result<PublicLinks>> {
    return call(`${base(workspaceId)}/public-links`);
  }

  allowPublicLinks(workspaceId: string, enabled: boolean): Promise<Result<PublicLinks>> {
    return call(`${base(workspaceId)}/public-links`, 'PUT', { enabled });
  }

  publicLink(workspaceId: string, pageId: string): Promise<Result<PagePublicLink>> {
    return call(`${base(workspaceId)}/pages/${encodeURIComponent(pageId)}/public-link`);
  }

  createPublicLink(workspaceId: string, pageId: string): Promise<Result<PagePublicLink>> {
    return call(`${base(workspaceId)}/pages/${encodeURIComponent(pageId)}/public-link`, 'POST');
  }

  revokePublicLink(workspaceId: string, pageId: string): Promise<Result<{ ok: true }>> {
    return call(`${base(workspaceId)}/pages/${encodeURIComponent(pageId)}/public-link`, 'DELETE');
  }

  /** Página aberta por um link público: não precisa de sessão. */
  sharedPage(token: string): Promise<Result<SharedPage>> {
    return call(`/api/public/${encodeURIComponent(token)}`);
  }

  finishReview(
    workspaceId: string,
    pageId: string,
  ): Promise<Result<{ review: PageReview | null }>> {
    return call(`${base(workspaceId)}/pages/${encodeURIComponent(pageId)}/review/done`, 'POST');
  }

  /** Ids das páginas com a revisão vencida. */
  overdueReviews(workspaceId: string): Promise<Result<string[]>> {
    return call(`${base(workspaceId)}/reviews/overdue`);
  }

  /** Favoritas e recentes da pessoa (ADR 0040). */
  shortcuts(workspaceId: string): Promise<Result<Shortcuts>> {
    return call(`${base(workspaceId)}/shortcuts`);
  }

  /** Põe a página nas recentes e devolve o que a pessoa marcou nela. */
  pageOpened(workspaceId: string, pageId: string): Promise<Result<PageMarks>> {
    return call(`${base(workspaceId)}/pages/${encodeURIComponent(pageId)}/opened`, 'POST');
  }

  markPage(workspaceId: string, pageId: string, input: PageMarksInput): Promise<Result<PageMarks>> {
    return call(`${base(workspaceId)}/pages/${encodeURIComponent(pageId)}/marks`, 'PUT', input);
  }

  deletePage(workspaceId: string, pageId: string): Promise<Result<null>> {
    return call(`${base(workspaceId)}/pages/${encodeURIComponent(pageId)}`, 'DELETE');
  }

  /** Página com a revisão mais recente do Staging (null se ainda não houver). */
  staging(workspaceId: string, pageId: string): Promise<Result<StagingView>> {
    return call(`${base(workspaceId)}/pages/${encodeURIComponent(pageId)}/staging`);
  }

  /** Quem editou cada trecho por último (ADR 0029); `blame` null = sem conteúdo ou não publicada. */
  blame(
    workspaceId: string,
    pageId: string,
    source: 'staging' | 'production',
  ): Promise<Result<{ blame: BlameView | null }>> {
    return call(`${base(workspaceId)}/pages/${encodeURIComponent(pageId)}/${source}/blame`);
  }

  /** Pede a publicação do Staging atual (o rascunho vira revisão e abre o pedido). */
  requestPromotion(
    workspaceId: string,
    pageId: string,
    input: PromotionCreate,
  ): Promise<Result<PromotionRequest>> {
    return call(
      `${base(workspaceId)}/pages/${encodeURIComponent(pageId)}/promotions`,
      'POST',
      input,
    );
  }

  promotions(
    workspaceId: string,
    query: { status: PromotionStatus | 'all'; pageId?: string },
  ): Promise<Result<PromotionRequest[]>> {
    const params = new URLSearchParams({ status: query.status });
    if (query.pageId) params.set('pageId', query.pageId);
    return call(`${base(workspaceId)}/promotions?${params}`);
  }

  promotion(workspaceId: string, promotionId: string): Promise<Result<PromotionDetail>> {
    return call(`${base(workspaceId)}/promotions/${encodeURIComponent(promotionId)}`);
  }

  /** Aprova, recusa ou cancela um pedido de publicação. */
  decidePromotion(
    workspaceId: string,
    promotionId: string,
    decision: 'approve' | 'reject' | 'cancel',
    input: PromotionDecision = {},
  ): Promise<Result<PromotionDetail>> {
    return call(
      `${base(workspaceId)}/promotions/${encodeURIComponent(promotionId)}/${decision}`,
      'POST',
      input,
    );
  }

  /** Versão oficial da página (o navegador revalida com ETag; 304 vira a resposta guardada). */
  production(workspaceId: string, pageId: string): Promise<Result<ProductionView>> {
    return this.withOffline(
      offlineKeys.page(workspaceId, pageId),
      call(`${base(workspaceId)}/pages/${encodeURIComponent(pageId)}/production`),
    );
  }

  /** Páginas publicadas na Produção (para marcar na árvore). */
  publishedPages(workspaceId: string): Promise<Result<PublishedPage[]>> {
    return this.withOffline(
      offlineKeys.published(workspaceId),
      call(`${base(workspaceId)}/production`),
    );
  }

  /** Índice global do workspace (tela Mapa). */
  index(workspaceId: string): Promise<Result<WorkspaceIndex>> {
    return call(`${base(workspaceId)}/index`);
  }

  /** Endereço do índice em Markdown (`index.md`), para baixar ou copiar para um agente de IA. */
  indexMarkdownUrl(workspaceId: string): string {
    return `${base(workspaceId)}/index.md`;
  }

  async indexMarkdown(workspaceId: string): Promise<Result<string>> {
    try {
      const response = await fetch(this.indexMarkdownUrl(workspaceId));
      if (!response.ok)
        return { error: serverMessage(response.status, null), status: response.status };
      return { data: await response.text() };
    } catch {
      return { error: offlineError() };
    }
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

  /** O que uma sessão ao vivo mudou (do início dela até o rascunho salvo). */
  sessionDiff(workspaceId: string, sessionId: string): Promise<Result<SessionDiff>> {
    return call(`${base(workspaceId)}/sessions/${encodeURIComponent(sessionId)}/diff`);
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

  /**
   * Leitura do Publicado que funciona sem rede (ADR 0021): a resposta boa fica salva no aparelho e,
   * sem resposta do server, volta a versão salva (se a sessão salva ainda vale).
   */
  private async withOffline<T>(key: string, request: Promise<Result<T>>): Promise<Result<T>> {
    const result = await request;
    if (result.error === undefined) {
      void this.offline.save(key, result.data);
      return result;
    }
    if (result.status !== undefined || !(await this.offline.savedUser())) return result;
    const saved = await this.offline.load<T>(key);
    return saved === undefined ? result : { data: saved };
  }
}

const base = (workspaceId: string) => `/api/workspaces/${encodeURIComponent(workspaceId)}`;

// 400 e 409 trazem mensagens em pt-BR do server; os outros status viram mensagens simples daqui.
export async function call<T>(url: string, method = 'GET', body?: unknown): Promise<Result<T>> {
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
    return { error: offlineError() };
  }
}

/** Sem resposta do server (rede caiu, VPN desligada, server fora). Sem `status` no Result. */
export function offlineError(): string {
  return currentMessages().apiErrors.offline;
}

// Mensagens para quem não é técnico: o que aconteceu e o que fazer (no idioma atual).
function serverMessage(status: number, payload: unknown): string {
  if (status !== 400 && status !== 409)
    return currentMessages().apiErrors.status[status] ?? genericError();
  const message = (payload as { message?: unknown } | null)?.message;
  if (Array.isArray(message) && typeof message[0] === 'string') return message[0];
  return typeof message === 'string' ? message : genericError();
}
