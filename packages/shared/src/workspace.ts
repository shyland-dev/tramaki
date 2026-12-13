import { z } from 'zod';
import type { Permission, Role } from './roles.ts';

// Slug do workspace: vai na URL (/w/<slug>). Minúsculas, números e hífens.
export const workspaceSlugSchema = z
  .string()
  .min(2, 'Use ao menos 2 caracteres.')
  .max(48, 'Use no máximo 48 caracteres.')
  .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, 'Use letras minúsculas, números e hífens.');

export const workspaceNameSchema = z
  .string()
  .trim()
  .min(1, 'Informe o nome.')
  .max(80, 'Use no máximo 80 caracteres.');

/** Gera um slug a partir do nome (sem acentos, minúsculo, hífens). */
export function slugify(value: string): string {
  return value
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48)
    .replace(/-+$/g, '');
}

/** Resposta de GET /api/workspaces/:workspaceId/me. */
export interface WorkspaceAccess {
  workspaceId: string;
  role: Role;
  permissions: Permission[];
}

/** Situação de um convite visto de fora (link público). */
export type InvitationState = 'pending' | 'expired' | 'closed';

/**
 * Resposta pública de GET /api/invitations/:id: o mínimo para a tela de convite
 * sugerir "criar conta" ou "entrar" antes de existir sessão.
 */
export interface InvitationPreview {
  id: string;
  workspaceName: string;
  /** Para ir direto ao workspace depois de aceitar. */
  workspaceSlug: string;
  email: string;
  role: string;
  inviterName: string;
  /** Já existe conta com o email do convite (mostra "Entrar" em vez de "Criar conta"). */
  accountExists: boolean;
  state: InvitationState;
}
