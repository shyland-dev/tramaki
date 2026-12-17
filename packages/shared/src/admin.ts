import { z } from 'zod';

// Administração da instalação (ADR 0030): /admin no web e /api/admin no server.

/** Itens por página das listas do /admin. */
export const ADMIN_PAGE_SIZE = 50;

/** O que a auditoria da instalação registra. */
export const INSTANCE_ACTIONS = [
  'user.blocked',
  'user.unblocked',
  'user.sessions_ended',
  'admin.granted',
  'admin.revoked',
] as const;
export type InstanceAction = (typeof INSTANCE_ACTIONS)[number];

export const adminListQuerySchema = z.object({
  q: z.string().trim().max(200).default(''),
  offset: z.coerce.number().int().min(0).max(1_000_000).default(0),
});
export type AdminListQuery = z.infer<typeof adminListQuerySchema>;

export interface AdminList<T> {
  items: T[];
  /** Total com o filtro aplicado (a lista vem em páginas). */
  total: number;
}

/**
 * Como a conta é admin da instalação: pelo `ADMIN_EMAILS` (só muda no servidor) ou dado por outro
 * admin no /admin. `null`: conta comum.
 */
export type InstanceAdminSource = 'env' | 'granted' | null;

export interface AdminUser {
  id: string;
  name: string;
  email: string;
  emailVerified: boolean;
  image: string | null;
  admin: InstanceAdminSource;
  blockedAt: string | null;
  createdAt: string;
  /** Última atividade das sessões abertas; null sem sessão. */
  lastSeenAt: string | null;
  sessions: number;
  workspaces: number;
}

/** Só dados da instalação: nada de spaces, títulos ou conteúdo de página. */
export interface AdminWorkspace {
  id: string;
  name: string;
  slug: string;
  createdAt: string;
  owners: string[];
  members: number;
  pages: number;
}

export const adminUserUpdateSchema = z
  .object({ blocked: z.boolean().optional(), admin: z.boolean().optional() })
  .refine((input) => (input.blocked === undefined) !== (input.admin === undefined), {
    message: 'Informe blocked ou admin.',
  });
export type AdminUserUpdate = z.infer<typeof adminUserUpdateSchema>;

/** GET /api/me */
export interface Me {
  id: string;
  name: string;
  email: string;
  emailVerified: boolean;
  image?: string | null;
  /** Admin da instalação (ADR 0030): vê o /admin. */
  admin: boolean;
}
