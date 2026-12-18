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
  'settings.updated',
  'config.updated',
  'config.removed',
  'branding.updated',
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
  /** Pode criar workspaces (regra da instalação). */
  canCreateWorkspaces: boolean;
}

/** Regras da instalação que um admin muda no /admin. */
export const instanceSettingsSchema = z.object({
  /** `invite`: só cria conta quem tem convite pendente, email em ADMIN_EMAILS ou entra por SSO. */
  signup: z.enum(['open', 'invite']),
  /** Quem pode criar workspaces. */
  workspaceCreation: z.enum(['everyone', 'admins']),
});
export type InstanceSettings = z.infer<typeof instanceSettingsSchema>;

export const DEFAULT_INSTANCE_SETTINGS: InstanceSettings = {
  signup: 'open',
  workspaceCreation: 'everyone',
};

export const instanceSettingsUpdateSchema = instanceSettingsSchema
  .partial()
  .refine((input) => Object.keys(input).length > 0, { message: 'Nada para mudar.' });
export type InstanceSettingsUpdate = z.infer<typeof instanceSettingsUpdateSchema>;

/** Estado do servidor, para quem administra. Sem segredos nem endereços internos. */
export interface InstanceStatus {
  version: string;
  /** Release mais nova, quando há uma. */
  latest: { version: string; url: string } | null;
  startedAt: string;
  memoryBytes: number;
  database: { version: string; sizeBytes: number };
  counts: { users: number; workspaces: number; pages: number; openSessions: number };
  features: { email: boolean; mcp: boolean; sso: boolean; semanticSearch: boolean };
  /** Backup automático (ADR 0035). Nulo: nenhum registrado (desligado, ou feito por fora). */
  backup: BackupStatus | null;
}

export interface BackupStatus {
  /** O último que deu certo, já com a restauração testada. */
  last: { at: string; file: string; sizeBytes: number; pages: number } | null;
  /** Falha mais nova que o último que deu certo. */
  failure: { at: string; error: string } | null;
  /** Sem backup bom há mais de dois dias. */
  late: boolean;
}

export interface InstanceEvent {
  id: string;
  actor: { id: string | null; name: string };
  action: InstanceAction;
  target: { type: string; id: string | null; label: string };
  data: Record<string, unknown>;
  createdAt: string;
}
