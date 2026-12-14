import { Injectable, inject } from '@angular/core';
import type { AssignableRole, InvitationPreview, WorkspaceAccess } from '@tramaki/shared';
import { AUTH_CLIENT } from '../auth/auth-client';
import { genericError } from '../auth/auth-errors';
import { currentMessages } from '../i18n/i18n';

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

/** Resultado padrão: `error` no idioma atual quando falha (`status` HTTP quando o server respondeu). */
export type Result<T> =
  { data: T; error?: undefined } | { data?: undefined; error: string; status?: number };

function fail<T>(error: { code?: string } | null | undefined): Result<T> {
  return {
    error: (error?.code && currentMessages().workspaceErrors[error.code]) || genericError(),
  };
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
        : { error: genericError() };
    } catch {
      return { error: genericError() };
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

  /** Resumo público do convite (funciona sem sessão). */
  async preview(id: string): Promise<InvitationPreview | null> {
    try {
      const response = await fetch(`/api/invitations/${encodeURIComponent(id)}`);
      return response.ok ? ((await response.json()) as InvitationPreview) : null;
    } catch {
      return null;
    }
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
