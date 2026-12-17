import { Injectable, inject, signal } from '@angular/core';
import { type CanActivateFn, Router } from '@angular/router';
import type { AdminList, AdminUser, AdminUserUpdate, AdminWorkspace, Me } from '@tramaki/shared';
import { AuthService } from '../auth/auth.service';
import { call } from '../workspaces/wiki.service';
import type { Result } from '../workspaces/workspace.service';

/** Cliente da administração da instalação (/api/admin, ADR 0030). */
@Injectable({ providedIn: 'root' })
export class AdminService {
  private readonly auth = inject(AuthService);
  /** De quem é a resposta guardada: trocar de conta sem recarregar pergunta de novo. */
  private checked: { userId: string; request: Promise<boolean> } | null = null;

  /** Mostra o link do /admin. Quem decide de verdade é o server, em cada rota. */
  readonly isAdmin = signal(false);

  async check(): Promise<boolean> {
    const userId = this.auth.user()?.id;
    if (!userId) {
      this.checked = null;
      this.isAdmin.set(false);
      return false;
    }
    if (this.checked?.userId !== userId) {
      const request = call<Me>('/api/me').then((result) => {
        // Sem resposta (offline): não guarda, para a próxima tela tentar de novo.
        if (result.error !== undefined) this.checked = null;
        return result.data?.admin ?? false;
      });
      this.checked = { userId, request };
    }
    const admin = await this.checked.request;
    if (this.auth.user()?.id === userId) this.isAdmin.set(admin);
    return admin;
  }

  users(q: string, offset: number): Promise<Result<AdminList<AdminUser>>> {
    return call(`/api/admin/users?${query(q, offset)}`);
  }

  updateUser(userId: string, input: AdminUserUpdate): Promise<Result<AdminUser>> {
    return call(`/api/admin/users/${encodeURIComponent(userId)}`, 'PATCH', input);
  }

  endSessions(userId: string): Promise<Result<null>> {
    return call(`/api/admin/users/${encodeURIComponent(userId)}/sessions`, 'DELETE');
  }

  workspaces(q: string, offset: number): Promise<Result<AdminList<AdminWorkspace>>> {
    return call(`/api/admin/workspaces?${query(q, offset)}`);
  }
}

const query = (q: string, offset: number) =>
  new URLSearchParams({ ...(q && { q }), offset: String(offset) }).toString();

/** /admin só abre para admin da instalação; os outros voltam ao início. */
export const adminGuard: CanActivateFn = async () => {
  const router = inject(Router);
  return (await inject(AdminService).check()) || router.createUrlTree(['/']);
};
