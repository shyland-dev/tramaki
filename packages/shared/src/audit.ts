import { z } from 'zod';
import type { Locale } from './locale.ts';
import {
  PERMISSION_LABELS_BY_LOCALE,
  ROLE_LABELS_BY_LOCALE,
  isRole,
  type RestrictablePermission,
} from './roles.ts';

export const AUDIT_ACTIONS = [
  'workspace.created',
  'workspace.updated',
  'workspace.permission_changed',
  'workspace.public_links_changed',
  'invitation.created',
  'invitation.canceled',
  'invitation.rejected',
  'member.joined',
  'member.role_changed',
  'member.removed',
  'member.left',
  'space.created',
  'space.updated',
  'space.deleted',
  'space.restored',
  'space.joined',
  'space.invitation_rejected',
  'page.created',
  'page.updated',
  'page.deleted',
  'page.restored',
  'page.review_set',
  'page.reviewed',
  'page.link_created',
  'page.link_revoked',
  'template.created',
  'template.deleted',
  'comment.created',
  'comment.replied',
  'comment.resolved',
  'comment.reopened',
  'comment.deleted',
  'revision.created',
  'session.started',
  'session.finalized',
  'promotion.requested',
  'promotion.approved',
  'promotion.rejected',
  'promotion.cancelled',
  'integration.connected',
  'integration.disconnected',
  'git.configured',
  'git.removed',
  'git.pushed',
  'webhook.created',
  'webhook.updated',
  'webhook.removed',
] as const;
export type AuditAction = (typeof AUDIT_ACTIONS)[number];

/** Filtros da tela de atividade. `members` só para quem gerencia membros (emails e papéis). */
export const AUDIT_CATEGORIES = ['all', 'pages', 'revisions', 'promotions', 'members'] as const;
export type AuditCategory = (typeof AUDIT_CATEGORIES)[number];

export function auditCategory(
  action: AuditAction,
): Exclude<AuditCategory, 'all'> | 'workspace' | 'comments' {
  // Sem filtro próprio na atividade: aparecem em "Tudo" e na atividade da página.
  if (action.startsWith('comment.')) return 'comments';
  if (action.startsWith('revision.') || action.startsWith('session.')) return 'revisions';
  if (action.startsWith('promotion.')) return 'promotions';
  if (action.startsWith('member.') || action.startsWith('invitation.')) return 'members';
  if (/^(workspace|integration|git|webhook)\./.test(action)) return 'workspace';
  return 'pages';
}

/** Aviso de mudança do SSE do workspace (#162): a categoria do evento de auditoria. */
export type WorkspaceChange = ReturnType<typeof auditCategory>;

/** Resposta da consulta longa dos avisos ao vivo (ADR 0018), usada quando o proxy segura o SSE. */
export interface LivePoll<T extends string = string> {
  /** Vai no `?since=` da próxima consulta. */
  seq: number;
  changes: T[];
  /** O server reiniciou e pode ter perdido avisos: recarregar tudo. */
  resync: boolean;
}

export interface AuditEvent {
  id: string;
  actor: { type: 'user' | 'agent' | 'system'; id: string | null; name: string };
  action: AuditAction;
  target: { type: string; id: string | null; label: string };
  pageId: string | null;
  data: Record<string, unknown>;
  createdAt: string;
}

export const activityQuerySchema = z.object({
  pageId: z.string().min(1).optional(),
  category: z.enum(AUDIT_CATEGORIES).default('all'),
  /** Paginação: eventos anteriores a esta data (ISO). */
  before: z.iso.datetime({ offset: true }).optional(),
  limit: z.coerce.number().int().min(1).max(100).default(50),
});
export type ActivityQuery = z.infer<typeof activityQuerySchema>;

const roleName = (role: unknown, locale: Locale = 'pt-BR') =>
  isRole(role) ? ROLE_LABELS_BY_LOCALE[locale][role] : String(role ?? '');

const permissionName = (permission: unknown, locale: Locale = 'pt-BR') =>
  PERMISSION_LABELS_BY_LOCALE[locale][permission as RestrictablePermission] ??
  String(permission ?? '');

type AuditSummary = Pick<AuditEvent, 'action' | 'target' | 'data'>;

/**
 * Frase completa de um evento automático (ator `system`), sem parecer que uma pessoa fez (#136):
 * a tela mostra o selo "Automático" no lugar do nome. pt-BR por padrão (server e MCP); o web passa
 * o idioma escolhido (ADR 0020).
 */
export function describeSystemAudit(event: AuditSummary, locale: Locale = 'pt-BR'): string {
  if (locale === 'en') return describeSystemEn(event);
  const label = event.target.label;
  const data = event.data;
  if (event.action === 'session.finalized') {
    const base = `A sessão ao vivo de ${label} fechou sozinha quando todos saíram`;
    if (!data['changed']) return `${base}, sem mudanças`;
    const editors = Array.isArray(data['editors']) ? (data['editors'] as string[]) : [];
    const by = editors.length ? `, editado por ${joinNames(editors)}` : '';
    return `${base} e salvou o rascunho${by}`;
  }
  return `O sistema ${describeAudit(event)}`;
}

/** Frase curta do que aconteceu (sem o nome do ator), para telas e agentes. pt-BR por padrão. */
export function describeAudit(event: AuditSummary, locale: Locale = 'pt-BR'): string {
  if (locale === 'en') return describeEn(event);
  const label = event.target.label;
  const data = event.data;
  switch (event.action) {
    case 'workspace.created':
      return `criou o workspace ${label}`;
    case 'workspace.updated':
      if (data['sso'] === 'added') return `configurou o login por SSO do domínio ${label}`;
      if (data['sso'] === 'removed') return `removeu o login por SSO do domínio ${label}`;
      return `alterou o workspace ${label}`;
    case 'workspace.permission_changed':
      return data['allowed']
        ? `devolveu ao papel ${roleName(data['role'])} a permissão “${permissionName(data['permission'])}”`
        : `tirou do papel ${roleName(data['role'])} a permissão “${permissionName(data['permission'])}”`;
    case 'workspace.public_links_changed':
      return data['enabled']
        ? `permitiu links públicos no workspace ${label}`
        : `bloqueou os links públicos do workspace ${label}`;
    case 'integration.connected':
      return `conectou o ${label} ao workspace (conta ${String(data['account'] ?? '')})`;
    case 'integration.disconnected':
      return `desconectou o ${label} do workspace`;
    case 'git.configured':
      return `configurou o envio do Publicado de ${label} para ${String(data['repository'])}`;
    case 'git.removed':
      return `desligou o envio do Publicado de ${label} para ${String(data['repository'])}`;
    case 'git.pushed':
      return `enviou o Publicado de ${label} para ${String(data['repository'])} (${String(data['files'])} ${data['files'] === 1 ? 'arquivo' : 'arquivos'})`;
    case 'webhook.created':
      return `criou o aviso externo ${label}`;
    case 'webhook.updated':
      return `alterou o aviso externo ${label}`;
    case 'webhook.removed':
      return `removeu o aviso externo ${label}`;
    case 'invitation.created':
      return `convidou ${label} como ${roleName(data['role'])}`;
    case 'invitation.canceled':
      return `cancelou o convite de ${label}`;
    case 'invitation.rejected':
      return `recusou o convite`;
    case 'member.joined':
      return data['via'] === 'sso'
        ? `entrou no workspace pelo SSO como ${roleName(data['role'])}`
        : `entrou no workspace como ${roleName(data['role'])}`;
    case 'member.role_changed':
      return `mudou o papel de ${label} de ${roleName(data['from'])} para ${roleName(data['to'])}`;
    case 'member.removed':
      return `removeu ${label} do workspace`;
    case 'member.left':
      return `saiu do workspace`;
    case 'space.created':
      return `criou o space ${label}`;
    case 'space.updated':
      if (Array.isArray(data['changes']) && data['changes'].includes('access'))
        return data['restricted']
          ? `restringiu o acesso ao space ${label}`
          : `abriu o space ${label} para todo o workspace`;
      return data['from'] && data['from'] !== label
        ? `renomeou o space ${String(data['from'])} para ${label}`
        : `alterou o space ${label}`;
    case 'space.deleted':
      return `excluiu o space ${label}`;
    case 'space.restored':
      return `restaurou o space ${label}`;
    case 'space.joined':
      return `aceitou o convite e entrou no space ${label}`;
    case 'space.invitation_rejected':
      return `recusou o convite para o space ${label}`;
    case 'page.created':
      return data['parentTitle']
        ? `criou a página ${label} dentro de ${String(data['parentTitle'])}`
        : `criou a página ${label}`;
    case 'page.updated':
      return data['from'] && data['from'] !== label
        ? `renomeou a página ${String(data['from'])} para ${label}`
        : `moveu ou alterou a página ${label}`;
    case 'page.deleted':
      return `excluiu a página ${label}`;
    case 'page.restored':
      return `restaurou a página ${label}`;
    case 'page.review_set': {
      if (!data['owner']) return `tirou o responsável e o prazo de revisão da página ${label}`;
      const months = Number(data['months'] ?? 0);
      const every = months === 1 ? 'todo mês' : `a cada ${months} meses`;
      return `definiu ${String(data['owner'])} como responsável pela página ${label}${months ? `, com revisão ${every}` : ''}`;
    }
    case 'page.reviewed':
      return `marcou a página ${label} como revisada`;
    case 'page.link_created':
      return `criou um link público para a página ${label}`;
    case 'page.link_revoked':
      return `revogou o link público da página ${label}`;
    case 'template.created':
      return `criou o modelo de página ${label}`;
    case 'template.deleted':
      return `excluiu o modelo de página ${label}`;
    case 'comment.created':
      return `comentou em ${label}`;
    case 'comment.replied':
      return `respondeu a um comentário em ${label}`;
    case 'comment.resolved':
      return `resolveu um comentário em ${label}`;
    case 'comment.reopened':
      return `reabriu um comentário em ${label}`;
    case 'comment.deleted':
      return `excluiu um comentário em ${label}`;
    case 'revision.created':
      return data['origin'] === 'session'
        ? `congelou o rascunho de ${label} na revisão #${String(data['number'])}`
        : `salvou a revisão #${String(data['number'])} de ${label}`;
    case 'session.started':
      return `abriu uma sessão ao vivo em ${label}`;
    case 'session.finalized': {
      // Fecha sozinha quando todos saem (ator = sistema); `editors` lista quem editou.
      const editors = Array.isArray(data['editors']) ? (data['editors'] as string[]) : [];
      if (!data['changed']) return `encerrou a sessão ao vivo de ${label} sem mudanças`;
      const by = editors.length ? `, editada por ${joinNames(editors)}` : '';
      return `salvou o rascunho de ${label} ao encerrar a sessão ao vivo${by}`;
    }
    case 'promotion.requested':
      return `pediu para publicar a revisão #${String(data['number'])} de ${label}`;
    case 'promotion.approved':
      return `aprovou e publicou a revisão #${String(data['number'])} de ${label}`;
    case 'promotion.rejected':
      return `recusou publicar a revisão #${String(data['number'])} de ${label}`;
    case 'promotion.cancelled':
      return data['replacedBy']
        ? `substituiu o pedido de publicação de ${label} por um mais novo`
        : `cancelou o pedido de publicação da revisão #${String(data['number'])} de ${label}`;
  }
}

function describeSystemEn(event: AuditSummary): string {
  const label = event.target.label;
  const data = event.data;
  if (event.action === 'session.finalized') {
    const base = `The live session of ${label} closed on its own when everyone left`;
    if (!data['changed']) return `${base}, with no changes`;
    const editors = Array.isArray(data['editors']) ? (data['editors'] as string[]) : [];
    const by = editors.length ? `, edited by ${joinNames(editors, 'and')}` : '';
    return `${base} and saved the draft${by}`;
  }
  return `The system ${describeEn(event)}`;
}

function describeEn(event: AuditSummary): string {
  const label = event.target.label;
  const data = event.data;
  const role = (value: unknown) => roleName(value, 'en');
  const number = String(data['number']);
  switch (event.action) {
    case 'workspace.created':
      return `created the workspace ${label}`;
    case 'workspace.updated':
      if (data['sso'] === 'added') return `set up SSO sign-in for the domain ${label}`;
      if (data['sso'] === 'removed') return `removed SSO sign-in for the domain ${label}`;
      return `changed the workspace ${label}`;
    case 'workspace.permission_changed':
      return data['allowed']
        ? `gave the ${role(data['role'])} role back the permission “${permissionName(data['permission'], 'en')}”`
        : `removed the permission “${permissionName(data['permission'], 'en')}” from the ${role(data['role'])} role`;
    case 'workspace.public_links_changed':
      return data['enabled']
        ? `allowed public links in the workspace ${label}`
        : `blocked public links in the workspace ${label}`;
    case 'integration.connected':
      return `connected ${label} to the workspace (account ${String(data['account'] ?? '')})`;
    case 'integration.disconnected':
      return `disconnected ${label} from the workspace`;
    case 'git.configured':
      return `set up publishing ${label} to ${String(data['repository'])}`;
    case 'git.removed':
      return `turned off publishing ${label} to ${String(data['repository'])}`;
    case 'git.pushed':
      return `sent the published pages of ${label} to ${String(data['repository'])} (${String(data['files'])} ${data['files'] === 1 ? 'file' : 'files'})`;
    case 'webhook.created':
      return `created the external notice ${label}`;
    case 'webhook.updated':
      return `changed the external notice ${label}`;
    case 'webhook.removed':
      return `removed the external notice ${label}`;
    case 'invitation.created':
      return `invited ${label} as ${role(data['role'])}`;
    case 'invitation.canceled':
      return `canceled the invitation for ${label}`;
    case 'invitation.rejected':
      return `declined the invitation`;
    case 'member.joined':
      return data['via'] === 'sso'
        ? `joined the workspace through SSO as ${role(data['role'])}`
        : `joined the workspace as ${role(data['role'])}`;
    case 'member.role_changed':
      return `changed the role of ${label} from ${role(data['from'])} to ${role(data['to'])}`;
    case 'member.removed':
      return `removed ${label} from the workspace`;
    case 'member.left':
      return `left the workspace`;
    case 'space.created':
      return `created the space ${label}`;
    case 'space.updated':
      if (Array.isArray(data['changes']) && data['changes'].includes('access'))
        return data['restricted']
          ? `restricted access to the space ${label}`
          : `opened the space ${label} to the whole workspace`;
      return data['from'] && data['from'] !== label
        ? `renamed the space ${String(data['from'])} to ${label}`
        : `changed the space ${label}`;
    case 'space.deleted':
      return `deleted the space ${label}`;
    case 'space.restored':
      return `restored the space ${label}`;
    case 'space.joined':
      return `accepted the invitation and joined the space ${label}`;
    case 'space.invitation_rejected':
      return `declined the invitation to the space ${label}`;
    case 'page.created':
      return data['parentTitle']
        ? `created the page ${label} inside ${String(data['parentTitle'])}`
        : `created the page ${label}`;
    case 'page.updated':
      return data['from'] && data['from'] !== label
        ? `renamed the page ${String(data['from'])} to ${label}`
        : `moved or changed the page ${label}`;
    case 'page.deleted':
      return `deleted the page ${label}`;
    case 'page.restored':
      return `restored the page ${label}`;
    case 'page.review_set': {
      if (!data['owner']) return `removed the owner and the review date of the page ${label}`;
      const months = Number(data['months'] ?? 0);
      const every = months === 1 ? 'every month' : `every ${months} months`;
      return `made ${String(data['owner'])} the owner of the page ${label}${months ? `, with a review ${every}` : ''}`;
    }
    case 'page.reviewed':
      return `marked the page ${label} as reviewed`;
    case 'page.link_created':
      return `created a public link to the page ${label}`;
    case 'page.link_revoked':
      return `revoked the public link to the page ${label}`;
    case 'template.created':
      return `created the page template ${label}`;
    case 'template.deleted':
      return `deleted the page template ${label}`;
    case 'comment.created':
      return `commented on ${label}`;
    case 'comment.replied':
      return `replied to a comment on ${label}`;
    case 'comment.resolved':
      return `resolved a comment on ${label}`;
    case 'comment.reopened':
      return `reopened a comment on ${label}`;
    case 'comment.deleted':
      return `deleted a comment on ${label}`;
    case 'revision.created':
      return data['origin'] === 'session'
        ? `froze the draft of ${label} as revision #${number}`
        : `saved revision #${number} of ${label}`;
    case 'session.started':
      return `opened a live session on ${label}`;
    case 'session.finalized': {
      const editors = Array.isArray(data['editors']) ? (data['editors'] as string[]) : [];
      if (!data['changed']) return `ended the live session of ${label} with no changes`;
      const by = editors.length ? `, edited by ${joinNames(editors, 'and')}` : '';
      return `saved the draft of ${label} when ending the live session${by}`;
    }
    case 'promotion.requested':
      return `asked to publish revision #${number} of ${label}`;
    case 'promotion.approved':
      return `approved and published revision #${number} of ${label}`;
    case 'promotion.rejected':
      return `declined to publish revision #${number} of ${label}`;
    case 'promotion.cancelled':
      return data['replacedBy']
        ? `replaced the publication request of ${label} with a newer one`
        : `canceled the publication request for revision #${number} of ${label}`;
  }
}

/** "Ana", "Ana e Bia", "Ana, Bia e Caio" (ou "and" em inglês). */
function joinNames(names: string[], and = 'e'): string {
  if (names.length < 2) return names.join('');
  return `${names.slice(0, -1).join(', ')} ${and} ${names.at(-1)}`;
}
