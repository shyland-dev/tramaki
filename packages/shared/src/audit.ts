import { z } from 'zod';
import { ROLE_LABELS, isRole } from './roles.ts';

export const AUDIT_ACTIONS = [
  'workspace.created',
  'workspace.updated',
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
  'page.created',
  'page.updated',
  'page.deleted',
  'revision.created',
  'session.started',
  'session.finalized',
  'promotion.requested',
  'promotion.approved',
  'promotion.rejected',
  'promotion.cancelled',
  'integration.connected',
  'integration.disconnected',
] as const;
export type AuditAction = (typeof AUDIT_ACTIONS)[number];

/** Filtros da tela de atividade. `members` só para quem gerencia membros (emails e papéis). */
export const AUDIT_CATEGORIES = ['all', 'pages', 'revisions', 'promotions', 'members'] as const;
export type AuditCategory = (typeof AUDIT_CATEGORIES)[number];

export function auditCategory(action: AuditAction): Exclude<AuditCategory, 'all'> | 'workspace' {
  if (action.startsWith('revision.') || action.startsWith('session.')) return 'revisions';
  if (action.startsWith('promotion.')) return 'promotions';
  if (action.startsWith('member.') || action.startsWith('invitation.')) return 'members';
  if (action.startsWith('workspace.') || action.startsWith('integration.')) return 'workspace';
  return 'pages';
}

/** Aviso de mudança do SSE do workspace (#162): a categoria do evento de auditoria. */
export type WorkspaceChange = ReturnType<typeof auditCategory>;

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

const roleName = (role: unknown) => (isRole(role) ? ROLE_LABELS[role] : String(role ?? ''));

/** Frase curta em pt-BR do que aconteceu (sem o nome do ator), para telas e agentes. */
/**
 * Frase completa de um evento automático (ator `system`), sem parecer que uma pessoa fez (#136):
 * a tela mostra o selo "Automático" no lugar do nome.
 */
export function describeSystemAudit(event: Pick<AuditEvent, 'action' | 'target' | 'data'>): string {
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

export function describeAudit(event: Pick<AuditEvent, 'action' | 'target' | 'data'>): string {
  const label = event.target.label;
  const data = event.data;
  switch (event.action) {
    case 'workspace.created':
      return `criou o workspace ${label}`;
    case 'workspace.updated':
      return `alterou o workspace ${label}`;
    case 'integration.connected':
      return `conectou o ${label} ao workspace (conta ${String(data['account'] ?? '')})`;
    case 'integration.disconnected':
      return `desconectou o ${label} do workspace`;
    case 'invitation.created':
      return `convidou ${label} como ${roleName(data['role'])}`;
    case 'invitation.canceled':
      return `cancelou o convite de ${label}`;
    case 'invitation.rejected':
      return `recusou o convite`;
    case 'member.joined':
      return `entrou no workspace como ${roleName(data['role'])}`;
    case 'member.role_changed':
      return `mudou o papel de ${label} de ${roleName(data['from'])} para ${roleName(data['to'])}`;
    case 'member.removed':
      return `removeu ${label} do workspace`;
    case 'member.left':
      return `saiu do workspace`;
    case 'space.created':
      return `criou o space ${label}`;
    case 'space.updated':
      return data['from'] && data['from'] !== label
        ? `renomeou o space ${String(data['from'])} para ${label}`
        : `alterou o space ${label}`;
    case 'space.deleted':
      return `excluiu o space ${label}`;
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

/** "Ana", "Ana e Bia", "Ana, Bia e Caio". */
function joinNames(names: string[]): string {
  if (names.length < 2) return names.join('');
  return `${names.slice(0, -1).join(', ')} e ${names.at(-1)}`;
}
