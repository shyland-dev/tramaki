import {
  type CanActivate,
  type ExecutionContext,
  ForbiddenException,
  Inject,
  Injectable,
} from '@nestjs/common';
import type { Db } from '@tramaki/db';
import { DB } from '../db/db.token.js';
import { readSettings } from './instance-settings.js';
import {
  ADMIN_CONFIG,
  adminSource,
  isGrantedAdmin,
  type AccountIdentity,
  type AdminConfig,
} from './instance.js';

export type SessionAccount = AccountIdentity & { id: string };

@Injectable()
export class InstanceAccess {
  constructor(
    @Inject(DB) private readonly db: Db,
    @Inject(ADMIN_CONFIG) private readonly config: AdminConfig,
  ) {}

  async isAdmin(user: SessionAccount): Promise<boolean> {
    if (adminSource(this.config, user, false)) return true;
    return isGrantedAdmin(this.db, user.id);
  }

  /** Regra da instalação: todos ou só admins globais criam workspaces. */
  async canCreateWorkspaces(user: SessionAccount): Promise<boolean> {
    const { workspaceCreation } = await readSettings(this.db);
    return workspaceCreation === 'everyone' || this.isAdmin(user);
  }
}

/** Só admin da instalação (ADR 0030). Roda depois do guard global, que já exigiu a sessão. */
@Injectable()
export class InstanceAdminGuard implements CanActivate {
  constructor(private readonly access: InstanceAccess) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const { user } = context.switchToHttp().getRequest<{ user?: SessionAccount | null }>();
    if (!user || !(await this.access.isAdmin(user)))
      throw new ForbiddenException('Só admins da instalação');
    return true;
  }
}
