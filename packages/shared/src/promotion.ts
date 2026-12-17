/**
 * Promoção Staging → Produção (regra 1, ADR 0009). Funciona como um pull request: alguém pede, o rascunho
 * vira uma revisão imutável e um reviewer/admin/owner lê o diff e aprova ou recusa. A Produção só muda
 * na aprovação.
 */
import { z } from 'zod';
import type { DiffLine } from './diff.ts';
import type { Revision, RevisionSummary } from './revision.ts';
import type { PageNode } from './wiki.ts';
import type { Locale } from './locale.ts';
import { can } from './roles.ts';

export const PROMOTION_STATUSES = ['open', 'approved', 'rejected', 'cancelled'] as const;
export type PromotionStatus = (typeof PROMOTION_STATUSES)[number];

export const PROMOTION_STATUS_LABELS_BY_LOCALE: Record<Locale, Record<PromotionStatus, string>> = {
  'pt-BR': {
    open: 'Aguardando revisão',
    approved: 'Aprovado',
    rejected: 'Recusado',
    cancelled: 'Cancelado',
  },
  en: {
    open: 'Awaiting review',
    approved: 'Approved',
    rejected: 'Rejected',
    cancelled: 'Cancelled',
  },
};

export const PROMOTION_STATUS_LABELS = PROMOTION_STATUS_LABELS_BY_LOCALE['pt-BR'];

const comment = z.string().trim().max(2000, 'Use no máximo 2000 caracteres.');

export const promotionCreateSchema = z.object({
  /** O que mudou e por quê (opcional), como a descrição de um pull request. */
  message: comment.optional(),
});
export type PromotionCreate = z.infer<typeof promotionCreateSchema>;

export const promotionDecisionSchema = z.object({ comment: comment.optional() });
export type PromotionDecision = z.infer<typeof promotionDecisionSchema>;

export const promotionListQuerySchema = z.object({
  status: z.enum([...PROMOTION_STATUSES, 'all']).default('open'),
  pageId: z.string().min(1).optional(),
});
export type PromotionListQuery = z.infer<typeof promotionListQuerySchema>;

export interface PromotionPerson {
  type: 'user' | 'agent';
  id: string | null;
  name: string;
}

export interface PromotionRequest {
  id: string;
  pageId: string;
  pageTitle: string;
  spaceId: string;
  status: PromotionStatus;
  message: string | null;
  /** Revisão de Staging que vai para a Produção. */
  revision: RevisionSummary;
  /** O que estava na Produção quando o pedido foi aberto (null = página ainda não publicada). */
  base: RevisionSummary | null;
  requestedBy: PromotionPerson;
  createdAt: string;
  decidedBy: { id: string | null; name: string } | null;
  decidedAt: string | null;
  decisionComment: string | null;
}

/** Pedido com o diff contra o que está na Produção agora. */
export interface PromotionDetail extends PromotionRequest {
  production: RevisionSummary | null;
  lines: DiffLine[];
  added: number;
  removed: number;
  /** A Produção já tem esta revisão ou uma mais nova: aprovar voltaria a página no tempo. */
  outdated: boolean;
  /** Quem lê é quem pediu, direto ou por um agente de IA (só em GET promotions/:id). */
  own?: boolean;
}

/** O que está publicado de uma página: a versão oficial, quem aprovou e quando. */
export interface ProductionView {
  page: PageNode;
  /** null = a página ainda não foi publicada. */
  revision: Revision | null;
  publishedAt: string | null;
  approvedBy: { id: string | null; name: string } | null;
  promotionId: string | null;
}

/** Páginas publicadas do workspace (para marcar na árvore). */
/** Página na Produção: alimenta a aba Produção e o selo da árvore de páginas. */
export interface PublishedPage {
  pageId: string;
  title: string;
  slug: string;
  spaceId: string;
  spaceName: string;
  revisionNumber: number;
  publishedAt: string;
  /** Quem aprovou a publicação (null em dados antigos sem o nome guardado). */
  approvedByName: string | null;
}

export type PromotionErrorCode =
  | 'nothing_to_promote'
  | 'promotion_closed'
  | 'promotion_outdated'
  | 'agent_cannot_approve'
  | 'own_request';

export interface PromotionError {
  message: string;
  code: PromotionErrorCode;
}

/**
 * Quem pode aprovar ou recusar: só pessoas (nunca agentes MCP, regra 3) com `promotion:approve`
 * (reviewer, admin ou owner).
 */
export function canDecidePromotion(
  actor: { type: 'user' | 'agent' | 'system' },
  role: string | null | undefined,
): boolean {
  return actor.type === 'user' && can(role, 'promotion:approve');
}

/** Aprovar só avança a Produção: uma revisão igual ou mais velha que a publicada fica desatualizada. */
export function isPromotionOutdated(
  revisionNumber: number,
  productionNumber: number | null,
): boolean {
  return productionNumber !== null && revisionNumber <= productionNumber;
}
