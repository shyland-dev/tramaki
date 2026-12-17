import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import {
  AlertComponent,
  AvatarComponent,
  BadgeComponent,
  ButtonComponent,
  DialogService,
  FormFieldComponent,
  IconButtonComponent,
  IconComponent,
  InputComponent,
  MenuComponent,
  MenuDirective,
  MenuItemComponent,
  SkeletonComponent,
  SnackbarService,
  TooltipDirective,
} from '@shyland-dev/ui';
import type { AdminUser, AdminUserUpdate } from '@tramaki/shared';
import { AuthService } from '../auth/auth.service';
import { I18n } from '../i18n/i18n';
import { AdminService } from './admin.service';
import { PagedList } from './paged-list';

/** /admin/users: contas da instalação. Bloquear, encerrar sessões e dar ou tirar o acesso de admin. */
@Component({
  selector: 'app-admin-users',
  imports: [
    AlertComponent,
    AvatarComponent,
    BadgeComponent,
    ButtonComponent,
    FormFieldComponent,
    IconButtonComponent,
    IconComponent,
    InputComponent,
    MenuComponent,
    MenuDirective,
    MenuItemComponent,
    SkeletonComponent,
    TooltipDirective,
  ],
  templateUrl: './admin-users.html',
  styleUrl: './admin-list.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class AdminUsers {
  private readonly admin = inject(AdminService);
  private readonly auth = inject(AuthService);
  private readonly dialogs = inject(DialogService);
  private readonly snackbar = inject(SnackbarService);
  protected readonly i18n = inject(I18n);
  protected readonly list = new PagedList<AdminUser>((q, offset) => this.admin.users(q, offset));

  constructor() {
    void this.list.load();
  }

  protected isSelf(user: AdminUser): boolean {
    return user.id === this.auth.user()?.id;
  }

  /** Ninguém altera a própria conta nem a de quem é admin pelo servidor (o server também recusa). */
  protected canChange(user: AdminUser): boolean {
    return !this.isSelf(user) && user.admin !== 'env';
  }

  protected dateTime(value: string): string {
    return this.i18n.date(value, { dateStyle: 'short', timeStyle: 'short' });
  }

  protected async setBlocked(user: AdminUser, blocked: boolean): Promise<void> {
    const t = this.i18n.t().admin.users;
    if (blocked && !(await this.confirm(t.blockTitle(user.name), t.blockMessage, t.block))) return;
    await this.update(user, { blocked }, blocked ? t.blockedDone : t.unblockedDone);
  }

  protected async setAdmin(user: AdminUser, admin: boolean): Promise<void> {
    const t = this.i18n.t().admin.users;
    if (admin && !(await this.confirm(t.grantTitle(user.name), t.grantMessage, t.grantAdmin)))
      return;
    await this.update(user, { admin }, admin ? t.grantedDone : t.revokedDone);
  }

  protected async endSessions(user: AdminUser): Promise<void> {
    const t = this.i18n.t().admin.users;
    if (!(await this.confirm(t.endTitle(user.name), t.endMessage, t.endSessions))) return;
    const result = await this.admin.endSessions(user.id);
    if (result.error !== undefined) {
      this.snackbar.show(result.error, { intent: 'danger' });
      return;
    }
    this.list.replace({ ...user, sessions: 0, lastSeenAt: null });
    this.snackbar.show(t.endedDone(user.name), { intent: 'success' });
  }

  private async update(
    user: AdminUser,
    input: AdminUserUpdate,
    done: (name: string) => string,
  ): Promise<void> {
    const result = await this.admin.updateUser(user.id, input);
    if (result.error !== undefined) {
      this.snackbar.show(result.error, { intent: 'danger' });
      return;
    }
    this.list.replace(result.data);
    this.snackbar.show(done(user.name), { intent: 'success' });
  }

  private confirm(title: string, message: string, confirmLabel: string): Promise<boolean> {
    return this.dialogs.confirm({
      title,
      message,
      confirmLabel,
      cancelLabel: this.i18n.t().common.cancel,
      intent: 'danger',
    });
  }
}
