import {
  ChangeDetectionStrategy,
  Component,
  inject,
  input,
  type OnInit,
  signal,
} from '@angular/core';
import { NonNullableFormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import {
  AlertComponent,
  ButtonComponent,
  DividerComponent,
  FormFieldComponent,
  IconComponent,
  InputComponent,
  TooltipDirective,
} from '@shyland-dev/ui';
import type { SocialProvider } from '@tramaki/shared';
import { AuthFrame } from './auth-frame';
import { AuthService } from './auth.service';
import { isOAuthFlow, safeRedirect } from './guards';
import { pageNavigation } from './leave';
import { authErrorMessage } from './auth-errors';
import { SocialButtons } from './social-buttons';
import { I18n } from '../i18n/i18n';

@Component({
  selector: 'app-login',
  imports: [
    ReactiveFormsModule,
    AuthFrame,
    RouterLink,
    AlertComponent,
    ButtonComponent,
    DividerComponent,
    FormFieldComponent,
    IconComponent,
    InputComponent,
    SocialButtons,
    TooltipDirective,
  ],
  templateUrl: './login.html',
  styleUrl: './auth-page.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class Login implements OnInit {
  private readonly auth = inject(AuthService);
  private readonly router = inject(Router);
  protected readonly i18n = inject(I18n);

  /** Query param `?redirect=` (rota de origem), ligado pelo router. */
  readonly redirect = input<string>();
  /** Query param `?email=` (vem do convite), pré-preenche o campo. */
  readonly email = input<string>();
  /** Query param `?error=`: o GitHub, Google, Microsoft ou SSO voltou sem login (código do erro). */
  readonly error = input<string>();
  /** Query param `?sig=`: o login faz parte do fluxo OAuth de um agente MCP. */
  readonly sig = input<string>();

  protected readonly form = inject(NonNullableFormBuilder).group({
    email: ['', [Validators.required, Validators.email]],
    password: ['', Validators.required],
  });
  protected readonly submitting = signal(false);
  protected readonly failure = signal<string | null>(null);
  protected readonly providers = signal<SocialProvider[]>([]);
  protected readonly ssoEnabled = signal(false);
  protected readonly ssoLoading = signal(false);

  constructor() {
    void this.auth.config().then((config) => {
      this.providers.set(config.socialProviders);
      this.ssoEnabled.set(config.ssoEnabled);
    });
  }

  ngOnInit(): void {
    const code = this.error();
    if (code) this.failure.set(authErrorMessage({ code }));
    const email = this.email();
    if (email) this.form.controls.email.setValue(email);
  }

  protected oauthFlow(): boolean {
    return isOAuthFlow(this.sig());
  }

  protected target(): string {
    return safeRedirect(this.redirect());
  }

  protected async submit(): Promise<void> {
    if (this.form.invalid) {
      this.form.markAllAsTouched();
      return;
    }
    this.submitting.set(true);
    this.failure.set(null);
    const { email, password } = this.form.getRawValue();
    const { error, continueTo } = await this.auth.signIn(email, password);
    this.submitting.set(false);
    if (error) {
      this.failure.set(error);
      return;
    }
    // Fluxo OAuth: segue para o consentimento (ou direto para o app do agente).
    if (continueTo) {
      pageNavigation.assign(continueTo);
      return;
    }
    await this.router.navigateByUrl(this.target());
  }

  /** SSO (ADR 0026): só o email importa; o provedor sai do domínio dele. */
  protected async signInSso(): Promise<void> {
    const email = this.form.controls.email;
    if (email.invalid) {
      email.markAsTouched();
      return;
    }
    this.ssoLoading.set(true);
    this.failure.set(null);
    const { error, url } = await this.auth.signInSso(email.value, this.target());
    if (url) {
      pageNavigation.assign(url);
      return;
    }
    this.ssoLoading.set(false);
    this.failure.set(error ?? null);
  }
}
