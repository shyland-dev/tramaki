import {
  ChangeDetectionStrategy,
  Component,
  computed,
  effect,
  inject,
  signal,
} from '@angular/core';
import { NgTemplateOutlet } from '@angular/common';
import { FormsModule } from '@angular/forms';
import {
  AlertComponent,
  BadgeComponent,
  ButtonComponent,
  CardComponent,
  DialogService,
  FormFieldComponent,
  IconButtonComponent,
  IconComponent,
  InputComponent,
  SelectComponent,
  type ShySelectOption,
  SnackbarService,
  TooltipDirective,
} from '@shyland-dev/ui';
import {
  ROLE_LABELS_BY_LOCALE,
  SSO_DEFAULT_ROLES,
  type SsoDefaultRole,
  type SsoProviderType,
  type SsoProviderView,
} from '@tramaki/shared';
import { AuthService } from '../auth/auth.service';
import { CurrentWorkspace } from './current-workspace';
import { WikiService } from './wiki.service';
import { I18n } from '../i18n/i18n';

// Login único (SSO) do workspace (ADR 0026): admin e dono cadastram o provedor OIDC ou SAML,
// provam o domínio por DNS e removem. Fica na aba Membros.
@Component({
  selector: 'app-workspace-sso',
  imports: [
    FormsModule,
    NgTemplateOutlet,
    AlertComponent,
    BadgeComponent,
    ButtonComponent,
    CardComponent,
    FormFieldComponent,
    IconButtonComponent,
    IconComponent,
    InputComponent,
    SelectComponent,
    TooltipDirective,
  ],
  templateUrl: './workspace-sso.html',
  styleUrl: './workspace-sso.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class WorkspaceSso {
  protected readonly i18n = inject(I18n);
  private readonly wiki = inject(WikiService);
  private readonly snackbar = inject(SnackbarService);
  private readonly dialogs = inject(DialogService);
  private readonly current = inject(CurrentWorkspace);

  protected readonly enabled = signal(false);
  protected readonly providers = signal<SsoProviderView[] | null>(null);
  protected readonly error = signal<string | null>(null);
  protected readonly busy = signal(false);
  protected readonly verifying = signal<string | null>(null);

  // Formulário de novo provedor.
  protected type: SsoProviderType = 'oidc';
  protected domain = '';
  protected defaultRole: SsoDefaultRole = 'viewer';
  protected issuer = '';
  protected clientId = '';
  protected clientSecret = '';
  protected metadata = '';
  protected readonly typeOptions: ShySelectOption[] = [
    { value: 'oidc', label: 'OpenID Connect (OIDC)' },
    { value: 'saml', label: 'SAML 2.0' },
  ];
  protected readonly roleOptions = computed<ShySelectOption[]>(() =>
    SSO_DEFAULT_ROLES.map((role) => ({
      value: role,
      label: ROLE_LABELS_BY_LOCALE[this.i18n.locale()][role],
    })),
  );

  private readonly workspaceId = computed(() => this.current.detail()?.id ?? null);
  /** Ligado no server e a pessoa gerencia o workspace (admin ou dono). */
  protected readonly visible = computed(
    () => this.enabled() && this.current.can('workspace:manage'),
  );

  constructor() {
    void inject(AuthService)
      .config()
      .then((config) => this.enabled.set(config.ssoEnabled));
    effect(() => {
      const id = this.workspaceId();
      if (id && this.visible()) void this.load(id);
    });
  }

  protected roleLabel(role: SsoDefaultRole): string {
    return ROLE_LABELS_BY_LOCALE[this.i18n.locale()][role];
  }

  protected canSave(): boolean {
    if (!this.domain.trim() || this.busy()) return false;
    return this.type === 'oidc'
      ? Boolean(this.issuer.trim() && this.clientId.trim() && this.clientSecret.trim())
      : Boolean(this.metadata.trim());
  }

  protected async add(): Promise<void> {
    const id = this.workspaceId();
    if (!id || !this.canSave()) return;
    const domain = this.domain.trim().toLowerCase();
    const common = { domain, defaultRole: this.defaultRole };
    this.busy.set(true);
    const result = await this.wiki.createSsoProvider(
      id,
      this.type === 'oidc'
        ? {
            type: 'oidc',
            ...common,
            issuer: this.issuer.trim(),
            clientId: this.clientId.trim(),
            clientSecret: this.clientSecret.trim(),
          }
        : { type: 'saml', ...common, metadata: this.metadata.trim() },
    );
    this.busy.set(false);
    if (result.error !== undefined) {
      this.snackbar.show(result.error, { intent: 'danger' });
      return;
    }
    this.domain = '';
    this.issuer = '';
    this.clientId = '';
    this.clientSecret = '';
    this.metadata = '';
    this.snackbar.show(this.i18n.t().sso.added(domain), { intent: 'success' });
    await this.load(id);
  }

  protected async verify(provider: SsoProviderView): Promise<void> {
    const id = this.workspaceId();
    if (!id) return;
    this.verifying.set(provider.providerId);
    const result = await this.wiki.verifySsoProvider(id, provider.providerId);
    this.verifying.set(null);
    if (result.error !== undefined) {
      this.snackbar.show(result.error, { intent: 'danger' });
      return;
    }
    this.snackbar.show(this.i18n.t().sso.verifyOk(provider.domain), { intent: 'success' });
    await this.load(id);
  }

  protected async remove(provider: SsoProviderView): Promise<void> {
    const id = this.workspaceId();
    if (!id) return;
    const t = this.i18n.t().sso;
    const confirmed = await this.dialogs.confirm({
      title: t.removeTitle(provider.domain),
      message: t.removeMessage,
      confirmLabel: t.remove,
      cancelLabel: this.i18n.t().common.cancel,
      intent: 'danger',
    });
    if (!confirmed) return;
    const result = await this.wiki.deleteSsoProvider(id, provider.providerId);
    if (result.error !== undefined) {
      this.snackbar.show(result.error, { intent: 'danger' });
      return;
    }
    this.snackbar.show(t.removed(provider.domain), { intent: 'success' });
    await this.load(id);
  }

  protected async copy(text: string): Promise<void> {
    try {
      await navigator.clipboard.writeText(text);
      this.snackbar.show(this.i18n.t().sso.copied, { intent: 'success' });
    } catch {
      this.snackbar.show(this.i18n.t().members.copyFailed, { intent: 'warning' });
    }
  }

  private async load(workspaceId: string): Promise<void> {
    const result = await this.wiki.ssoProviders(workspaceId);
    if (result.error !== undefined) {
      this.error.set(result.error);
      return;
    }
    this.error.set(null);
    this.providers.set(result.data);
  }
}
