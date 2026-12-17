import { ChangeDetectionStrategy, Component, effect, inject, signal } from '@angular/core';
import {
  AlertComponent,
  CardComponent,
  SkeletonComponent,
  SnackbarService,
  SwitchComponent,
} from '@shyland-dev/ui';
import {
  PERMISSION_LABELS_BY_LOCALE,
  RESTRICTABLE,
  RESTRICTABLE_ROLES,
  type RestrictablePermission,
  type RestrictableRole,
  ROLE_LABELS_BY_LOCALE,
  type RoleRestrictions,
} from '@tramaki/shared';
import { I18n } from '../i18n/i18n';
import { CurrentWorkspace } from './current-workspace';
import { WikiService } from './wiki.service';

// Permissões por papel (ADR 0031), na aba Membros: admin e dono desligam o que um papel pode fazer
// neste workspace. Cada chave salva na hora e fica na atividade.
@Component({
  selector: 'app-role-permissions',
  imports: [AlertComponent, CardComponent, SkeletonComponent, SwitchComponent],
  template: `
    @let t = i18n.t().rolePermissions;
    <shy-card class="card" [elevation]="1">
      <h2 slot="header" class="shy-h5">{{ t.title }}</h2>
      <p class="intro shy-small">{{ t.intro }}</p>
      @if (error(); as message) {
        <shy-alert intent="danger">{{ message }}</shy-alert>
      } @else if (restrictions(); as current) {
        <div class="roles">
          @for (role of roles; track role) {
            <section class="role" role="group" [attr.aria-labelledby]="'role-' + role">
              <h3 class="name shy-h6" [id]="'role-' + role">{{ roleLabel(role) }}</h3>
              <p class="always shy-small">{{ t.always[role] }}</p>
              @for (permission of restrictable[role]; track permission) {
                <div class="permission">
                  <shy-switch
                    [checked]="!isOff(current, role, permission)"
                    [disabled]="busy()"
                    (checkedChange)="toggle(role, permission, $event)"
                    >{{ permissionLabel(permission) }}</shy-switch
                  >
                  <p class="hint shy-small">{{ t.hints[permission] }}</p>
                </div>
              }
            </section>
          }
        </div>
        <p class="intro shy-small">{{ t.fixed }}</p>
      } @else {
        <shy-skeleton variant="text" />
      }
    </shy-card>
  `,
  styles: `
    .card {
      display: block;
      margin-block-start: var(--shy-space-8);
    }

    h2,
    .name,
    .intro,
    .always,
    .hint {
      margin-block-start: 0;
      margin-block-end: 0;
    }

    .intro,
    .always,
    .hint {
      color: var(--shy-color-text-muted);
    }

    .roles {
      display: grid;
      grid-template-columns: repeat(
        auto-fit,
        minmax(min(100%, calc(var(--shy-responsive-unit) * 110)), 1fr)
      );
      column-gap: var(--shy-space-6);
      row-gap: var(--shy-space-6);
      margin-block-start: var(--shy-space-5);
      margin-block-end: var(--shy-space-5);
    }

    .role {
      display: flex;
      flex-direction: column;
      row-gap: var(--shy-space-3);
    }

    .permission {
      display: flex;
      flex-direction: column;
      row-gap: var(--shy-space-1);
    }
  `,
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class RolePermissions {
  protected readonly i18n = inject(I18n);
  private readonly wiki = inject(WikiService);
  private readonly snackbar = inject(SnackbarService);
  private readonly current = inject(CurrentWorkspace);

  protected readonly roles = RESTRICTABLE_ROLES;
  protected readonly restrictable: Record<RestrictableRole, readonly RestrictablePermission[]> =
    RESTRICTABLE;
  protected readonly restrictions = signal<RoleRestrictions | null>(null);
  protected readonly error = signal<string | null>(null);
  protected readonly busy = signal(false);

  constructor() {
    effect(() => {
      const id = this.current.id();
      this.current.changes.workspace(); // ao vivo: outro admin mudou
      if (id) void this.load(id);
    });
  }

  protected roleLabel(role: RestrictableRole): string {
    return ROLE_LABELS_BY_LOCALE[this.i18n.locale()][role];
  }

  protected permissionLabel(permission: RestrictablePermission): string {
    return PERMISSION_LABELS_BY_LOCALE[this.i18n.locale()][permission];
  }

  protected isOff(
    restrictions: RoleRestrictions,
    role: RestrictableRole,
    permission: RestrictablePermission,
  ): boolean {
    return restrictions[role].includes(permission);
  }

  protected async toggle(
    role: RestrictableRole,
    permission: RestrictablePermission,
    allowed: boolean,
  ): Promise<void> {
    const id = this.current.id();
    if (!id) return;
    this.busy.set(true);
    const result = await this.wiki.setRolePermission(id, { role, permission, allowed });
    this.busy.set(false);
    if (result.error !== undefined) {
      this.snackbar.show(result.error, { intent: 'danger' });
      // A chave já virou na tela: recarrega para ela voltar ao que está valendo.
      this.restrictions.set(null);
      await this.load(id);
      return;
    }
    this.restrictions.set(result.data);
    this.snackbar.show(this.i18n.t().rolePermissions.saved(this.roleLabel(role)), {
      intent: 'success',
    });
  }

  private async load(workspaceId: string): Promise<void> {
    const result = await this.wiki.roleRestrictions(workspaceId);
    if (result.error !== undefined) {
      this.error.set(result.error);
      return;
    }
    this.error.set(null);
    this.restrictions.set(result.data);
  }
}
