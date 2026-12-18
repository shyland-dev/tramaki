import { Injectable, inject, signal } from '@angular/core';
import { type CanActivateFn, Router } from '@angular/router';
import type {
  AdminList,
  AdminUser,
  AdminUserUpdate,
  AdminWorkspace,
  Branding,
  BrandingUpdate,
  ConfigGroup,
  ConfigGroupView,
  ConfigValues,
  InstanceEvent,
  InstanceSettings,
  InstanceSettingsUpdate,
  InstanceStatus,
  Me,
} from '@tramaki/shared';
import { AuthService } from '../auth/auth.service';
import { call } from '../workspaces/wiki.service';
import type { Result } from '../workspaces/workspace.service';

/** Cliente da administração da instalação (/api/admin, ADR 0030). */
@Injectable({ providedIn: 'root' })
export class AdminService {
  private readonly auth = inject(AuthService);
  /** De quem é a resposta guardada: trocar de conta sem recarregar pergunta de novo. */
  private checked: { userId: string; request: Promise<Me | null> } | null = null;

  /** Mostra o link do /admin. Quem decide de verdade é o server, em cada rota. */
  readonly isAdmin = signal(false);
  /** Regra da instalação: sem ela, a Home não oferece criar workspace. */
  readonly canCreateWorkspaces = signal(true);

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
        return result.data ?? null;
      });
      this.checked = { userId, request };
    }
    const me = await this.checked.request;
    if (this.auth.user()?.id === userId) {
      this.isAdmin.set(me?.admin ?? false);
      this.canCreateWorkspaces.set(me?.canCreateWorkspaces ?? true);
    }
    return me?.admin ?? false;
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

  events(q: string, offset: number): Promise<Result<AdminList<InstanceEvent>>> {
    return call(`/api/admin/events?${query(q, offset)}`);
  }

  config(): Promise<Result<ConfigGroupView[]>> {
    return call('/api/admin/config');
  }

  saveConfig(group: ConfigGroup, values: ConfigValues): Promise<Result<ConfigGroupView>> {
    return call(`/api/admin/config/${group}`, 'PUT', { values });
  }

  removeConfig(group: ConfigGroup): Promise<Result<ConfigGroupView>> {
    return call(`/api/admin/config/${group}`, 'DELETE');
  }

  updateBranding(input: BrandingUpdate): Promise<Result<Branding>> {
    return call('/api/admin/branding', 'PUT', input);
  }

  status(): Promise<Result<InstanceStatus>> {
    return call('/api/admin/status');
  }

  settings(): Promise<Result<InstanceSettings>> {
    return call('/api/admin/settings');
  }

  updateSettings(input: InstanceSettingsUpdate): Promise<Result<InstanceSettings>> {
    return call('/api/admin/settings', 'PATCH', input);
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
