import { Injectable, inject } from '@angular/core';
import type { AssignableRole, WorkspaceAccess } from '@tramaki/shared';
import { AUTH_CLIENT } from '../auth/auth-client';
import { GENERIC_ERROR } from '../auth/auth-errors';

export interface WorkspaceSummary {
  id: string;
  name: string;
  slug: string;
}

export interface WorkspaceMember {
  id: string;
  userId: string;
  role: string;
  user: { name: string; email: string; image?: string | null };
}

export interface WorkspaceInvitation {
  id: string;
  email: string;
  role: string | null;
  status: string;
  expiresAt: Date | string;
}

export interface WorkspaceDetail extends WorkspaceSummary {
  members: WorkspaceMember[];
  invitations: WorkspaceInvitation[];
}

export interface InvitationDetail {
  id: string;
  email: string;
  role: string | null;
  organizationName: string;
  organizationSlug: string;
  inviterEmail: string;
}

/** Resultado padrão: `error` em pt-BR quando falha (`status` HTTP quando o server respondeu). */
export type Result<T> =
  { data: T; error?: undefined } | { data?: undefined; error: string; status?: number };

const MESSAGES: Record<string, string> = {
  ORGANIZATION_ALREADY_EXISTS: 'Já existe um workspace com esse endereço.',
  ORGANIZATION_SLUG_ALREADY_TAKEN: 'Já existe um workspace com esse endereço.',
  INVALID_WORKSPACE_SLUG: 'Endereço inválido: use letras minúsculas, números e hífens.',
  USER_IS_ALREADY_A_MEMBER_OF_THIS_ORGANIZATION: 'Essa pessoa já é membro do workspace.',
  USER_IS_ALREADY_INVITED_TO_THIS_ORGANIZATION: 'Já existe um convite pendente para esse email.',
  YOU_ARE_NOT_ALLOWED_TO_INVITE_USERS_TO_THIS_ORGANIZATION: 'Você não tem permissão para convidar.',
  YOU_ARE_NOT_THE_RECIPIENT_OF_THE_INVITATION:
    'Este convite é para outro email. Entre com a conta convidada.',
  INVITATION_NOT_FOUND: 'Convite não encontrado, expirado ou já usado.',
  OWNER_NOT_ASSIGNABLE: 'O papel de dono não pode ser atribuído.',
  YOU_CANNOT_LEAVE_THE_ORGANIZATION_AS_THE_ONLY_OWNER: 'O workspace precisa de pelo menos um dono.',
};

function fail<T>(error: { code?: string } | null | undefined): Result<T> {
  return { error: (error?.code && MESSAGES[error.code]) || GENERIC_ERROR };
}

// Workspaces, membros e convites pelo plugin organization do Better Auth.
@Injectable({ providedIn: 'root' })
export class WorkspaceService {
  private readonly org = inject(AUTH_CLIENT).organization;

  async list(): Promise<Result<WorkspaceSummary[]>> {
    const { data, error } = await this.org.list();
    return error ? fail(error) : { data: data ?? [] };
  }

  async create(name: string, slug: string): Promise<Result<WorkspaceSummary>> {
    const { data, error } = await this.org.create({ name, slug });
    return error || !data ? fail(error) : { data };
  }

  /** Workspace com membros e convites; só membros conseguem ler. */
  async bySlug(slug: string): Promise<Result<WorkspaceDetail>> {
    const { data, error } = await this.org.getFullOrganization({
      query: { organizationSlug: slug },
    });
    return error || !data ? fail(error) : { data: data as unknown as WorkspaceDetail };
  }

  /** Papel e permissões de domínio do usuário (GET /api/workspaces/:id/me). */
  async access(workspaceId: string): Promise<Result<WorkspaceAccess>> {
    try {
      const response = await fetch(`/api/workspaces/${encodeURIComponent(workspaceId)}/me`);
      return response.ok
        ? { data: (await response.json()) as WorkspaceAccess }
        : { error: GENERIC_ERROR };
    } catch {
      return { error: GENERIC_ERROR };
    }
  }

  async invite(
    workspaceId: string,
    email: string,
    role: AssignableRole,
  ): Promise<Result<WorkspaceInvitation>> {
    // Os tipos do client conhecem só os papéis padrão do Better Auth; os do Tramaki vêm do server.
    const { data, error } = await this.org.inviteMember({
      organizationId: workspaceId,
      email,
      role: role as never,
    });
    return error || !data ? fail(error) : { data: data as WorkspaceInvitation };
  }

  async cancelInvitation(invitationId: string): Promise<Result<true>> {
    const { error } = await this.org.cancelInvitation({ invitationId });
    return error ? fail(error) : { data: true };
  }

  async updateRole(
    workspaceId: string,
    memberId: string,
    role: AssignableRole,
  ): Promise<Result<true>> {
    const { error } = await this.org.updateMemberRole({
      organizationId: workspaceId,
      memberId,
      role,
    });
    return error ? fail(error) : { data: true };
  }

  async removeMember(workspaceId: string, memberId: string): Promise<Result<true>> {
    const { error } = await this.org.removeMember({
      organizationId: workspaceId,
      memberIdOrEmail: memberId,
    });
    return error ? fail(error) : { data: true };
  }

  async invitation(id: string): Promise<Result<InvitationDetail>> {
    const { data, error } = await this.org.getInvitation({ query: { id } });
    return error || !data ? fail(error) : { data: data as InvitationDetail };
  }

  async accept(id: string): Promise<Result<true>> {
    const { error } = await this.org.acceptInvitation({ invitationId: id });
    return error ? fail(error) : { data: true };
  }

  async reject(id: string): Promise<Result<true>> {
    const { error } = await this.org.rejectInvitation({ invitationId: id });
    return error ? fail(error) : { data: true };
  }
}

/** Link que o admin copia quando não há SMTP (ADR 0004). */
export function invitationLink(id: string, origin = globalThis.location?.origin ?? ''): string {
  return `${origin}/invite/${id}`;
}
