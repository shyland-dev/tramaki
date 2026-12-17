import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import {
  FormsModule,
  NonNullableFormBuilder,
  ReactiveFormsModule,
  Validators,
} from '@angular/forms';
import {
  AlertComponent,
  AvatarComponent,
  ButtonComponent,
  CardComponent,
  DialogService,
  FormFieldComponent,
  IconComponent,
  InputComponent,
  SelectComponent,
  type ShySelectOption,
  SnackbarService,
  TooltipDirective,
} from '@shyland-dev/ui';
import {
  ASSIGNABLE_ROLES,
  type AssignableRole,
  isRole,
  ROLE_LABELS_BY_LOCALE,
} from '@tramaki/shared';
import { AuthService } from '../auth/auth.service';
import { CurrentWorkspace } from './current-workspace';
import { PublicLinksSettings } from '../public-links/public-links-settings';
import { RolePermissions } from './role-permissions';
import { WorkspaceSso } from './workspace-sso';
import { invitationLink, WorkspaceService, type WorkspaceMember } from './workspace.service';
import { I18n } from '../i18n/i18n';

// Aba "Membros": lista, troca de papel, remoção e convites (admin e owner).
@Component({
  selector: 'app-members',
  imports: [
    FormsModule,
    ReactiveFormsModule,
    AlertComponent,
    AvatarComponent,
    ButtonComponent,
    CardComponent,
    FormFieldComponent,
    IconComponent,
    InputComponent,
    RolePermissions,
    PublicLinksSettings,
    SelectComponent,
    TooltipDirective,
    WorkspaceSso,
  ],
  templateUrl: './members.html',
  styleUrl: './members.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class Members {
  protected readonly i18n = inject(I18n);
  private readonly service = inject(WorkspaceService);
  private readonly snackbar = inject(SnackbarService);
  private readonly dialogs = inject(DialogService);
  private readonly auth = inject(AuthService);
  protected readonly current = inject(CurrentWorkspace);

  protected readonly roleOptions = computed<ShySelectOption[]>(() =>
    ASSIGNABLE_ROLES.map((role) => ({
      value: role,
      label: ROLE_LABELS_BY_LOCALE[this.i18n.locale()][role],
    })),
  );
  protected readonly manage = computed(() => this.current.can('members:manage'));
  protected readonly pending = computed(
    () =>
      this.current.detail()?.invitations.filter((invitation) => invitation.status === 'pending') ??
      [],
  );

  protected readonly inviting = signal(false);
  protected readonly inviteError = signal<string | null>(null);
  /** Link do último convite criado, para copiar. */
  protected readonly lastLink = signal<string | null>(null);

  protected readonly form = inject(NonNullableFormBuilder).group({
    email: ['', [Validators.required, Validators.email]],
    role: ['editor' as AssignableRole, Validators.required],
  });

  protected roleLabel(role: string | null): string {
    return isRole(role) ? ROLE_LABELS_BY_LOCALE[this.i18n.locale()][role] : (role ?? '');
  }

  protected isSelf(member: WorkspaceMember): boolean {
    return member.userId === this.auth.user()?.id;
  }

  protected link(id: string): string {
    return invitationLink(id);
  }

  protected async invite(): Promise<void> {
    const workspace = this.current.detail();
    if (!workspace) return;
    if (this.form.invalid) {
      this.form.markAllAsTouched();
      return;
    }
    this.inviting.set(true);
    this.inviteError.set(null);
    const { email, role } = this.form.getRawValue();
    const result = await this.service.invite(workspace.id, email.trim().toLowerCase(), role);
    this.inviting.set(false);
    if (result.error !== undefined) {
      this.inviteError.set(result.error);
      return;
    }
    this.lastLink.set(invitationLink(result.data.id));
    this.form.reset({ email: '', role });
    await this.current.refresh();
  }

  protected async copy(text: string): Promise<void> {
    try {
      await navigator.clipboard.writeText(text);
      this.snackbar.show(this.i18n.t().members.linkCopied, { intent: 'success' });
    } catch {
      this.snackbar.show(this.i18n.t().members.copyFailed, {
        intent: 'warning',
      });
    }
  }

  protected async changeRole(member: WorkspaceMember, role: unknown): Promise<void> {
    const workspace = this.current.detail();
    if (
      !workspace ||
      role === member.role ||
      !(ASSIGNABLE_ROLES as readonly unknown[]).includes(role)
    )
      return;
    const result = await this.service.updateRole(workspace.id, member.id, role as AssignableRole);
    if (result.error !== undefined) this.snackbar.show(result.error, { intent: 'danger' });
    else
      this.snackbar.show(
        this.i18n.t().members.roleChanged(member.user.name, this.roleLabel(role as string)),
        { intent: 'success' },
      );
    await this.current.refresh();
  }

  protected async remove(member: WorkspaceMember): Promise<void> {
    const workspace = this.current.detail();
    if (!workspace) return;
    const t = this.i18n.t();
    const confirmed = await this.dialogs.confirm({
      title: t.members.removeTitle(member.user.name),
      message: t.members.removeMessage,
      confirmLabel: t.members.remove,
      cancelLabel: t.common.cancel,
      intent: 'danger',
    });
    if (!confirmed) return;
    const result = await this.service.removeMember(workspace.id, member.id);
    if (result.error !== undefined) this.snackbar.show(result.error, { intent: 'danger' });
    await this.current.refresh();
  }

  protected async cancel(invitationId: string): Promise<void> {
    const result = await this.service.cancelInvitation(invitationId);
    if (result.error !== undefined) this.snackbar.show(result.error, { intent: 'danger' });
    await this.current.refresh();
  }
}
