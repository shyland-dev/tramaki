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
  InputComponent,
} from '@shyland-dev/ui';
import type { SocialProvider } from '@tramaki/shared';
import { AuthFrame } from './auth-frame';
import { AuthService, MIN_PASSWORD } from './auth.service';
import { safeRedirect } from './guards';
import { SocialButtons } from './social-buttons';
import { I18n } from '../i18n/i18n';

/** Mínimo padrão do Better Auth. */

@Component({
  selector: 'app-signup',
  imports: [
    ReactiveFormsModule,
    AuthFrame,
    RouterLink,
    AlertComponent,
    ButtonComponent,
    DividerComponent,
    FormFieldComponent,
    InputComponent,
    SocialButtons,
  ],
  templateUrl: './signup.html',
  styleUrl: './auth-page.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class Signup implements OnInit {
  private readonly auth = inject(AuthService);
  private readonly router = inject(Router);
  protected readonly i18n = inject(I18n);

  /** Query param `?redirect=` (ex.: volta para o convite depois do cadastro). */
  readonly redirect = input<string>();
  /** Query param `?email=` (vem do convite), pré-preenche o campo. */
  readonly email = input<string>();

  protected readonly minPassword = MIN_PASSWORD;
  protected readonly form = inject(NonNullableFormBuilder).group({
    name: ['', [Validators.required, Validators.maxLength(80)]],
    email: ['', [Validators.required, Validators.email]],
    password: [
      '',
      [Validators.required, Validators.minLength(MIN_PASSWORD), Validators.maxLength(128)],
    ],
  });
  protected readonly submitting = signal(false);
  protected readonly error = signal<string | null>(null);
  /** Email para onde foi o link de confirmação (só com SMTP ativo). */
  protected readonly verifyEmailSentTo = signal<string | null>(null);
  /** A instalação só aceita cadastro de quem foi convidado (ADR 0030). */
  protected readonly inviteOnly = signal(false);
  protected readonly providers = signal<SocialProvider[]>([]);

  constructor() {
    void this.auth.config().then((config) => {
      this.providers.set(config.socialProviders);
      this.inviteOnly.set(config.signup === 'invite');
    });
  }

  ngOnInit(): void {
    const email = this.email();
    if (email) this.form.controls.email.setValue(email);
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
    this.error.set(null);
    const { name, email, password } = this.form.getRawValue();
    const result = await this.auth.signUp(name.trim(), email, password, this.target());
    this.submitting.set(false);
    if (result.error) {
      this.error.set(result.error);
    } else if (result.verifyEmail) {
      this.verifyEmailSentTo.set(email);
    } else {
      await this.router.navigateByUrl(this.target());
    }
  }
}
