import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import {
  AlertComponent,
  ButtonComponent,
  EmptyStateComponent,
  IconComponent,
  InputComponent,
  SkeletonComponent,
  SnackbarService,
  SegmentedComponent,
  SegmentedItemComponent,
} from '@shyland-dev/ui';
import type { ConnectedApp } from '@tramaki/shared';
import { ConnectedAppsStore } from '../agents/connected-apps';
import { AuthService, MIN_PASSWORD } from '../auth/auth.service';
import { ThemeSwitch } from '../brand/theme-switch';
import { I18n } from '../i18n/i18n';
import { LOCALE_NAMES, LOCALES, type Locale } from '../i18n/locale';
import { FONT_SCALES, setFontScale, storedFontScale, type FontScale } from './font-scale';

/**
 * /settings (#160): ajustes da pessoa, valem em todos os workspaces. Aparência (tema, tamanho da
 * fonte e idioma, guardados no aparelho; ADR 0020), conta (troca de senha) e os agentes de IA
 * autorizados. As integrações ficam na aba Integrações de cada workspace (ADR 0019).
 */
@Component({
  selector: 'app-settings',
  imports: [
    FormsModule,
    AlertComponent,
    ButtonComponent,
    EmptyStateComponent,
    IconComponent,
    InputComponent,
    SkeletonComponent,
    ThemeSwitch,
    SegmentedComponent,
    SegmentedItemComponent,
  ],
  templateUrl: './settings.html',
  styleUrl: './settings.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class Settings {
  protected readonly auth = inject(AuthService);
  private readonly snackbar = inject(SnackbarService);
  protected readonly apps = inject(ConnectedAppsStore);

  protected readonly i18n = inject(I18n);
  protected readonly fontScales = FONT_SCALES;
  protected readonly locales = LOCALES;
  protected readonly localeNames = LOCALE_NAMES;
  protected readonly fontScale = signal<FontScale>(storedFontScale());

  /** null enquanto confere se a conta tem senha. */
  protected readonly hasPassword = signal<boolean | null>(null);
  protected readonly minPassword = MIN_PASSWORD;
  protected currentPassword = '';
  protected newPassword = '';
  protected confirmPassword = '';
  protected readonly savingPassword = signal(false);
  protected readonly passwordError = signal<string | null>(null);

  constructor() {
    void this.apps.load();
    void this.auth.hasPassword().then(
      (has) => this.hasPassword.set(has),
      () => this.hasPassword.set(false),
    );
  }

  protected chooseFontScale(scale: FontScale): void {
    setFontScale(scale);
    this.fontScale.set(scale);
  }

  protected chooseLocale(locale: Locale): void {
    this.i18n.set(locale);
  }

  /** Mensagem do que falta no formulário de senha; null quando pode enviar. */
  protected passwordProblem(): string | null {
    const t = this.i18n.t().settings;
    if (!this.currentPassword || !this.newPassword) return t.fillPasswords;
    if (this.newPassword.length < MIN_PASSWORD) return t.shortPassword(MIN_PASSWORD);
    if (this.newPassword !== this.confirmPassword) return t.mismatch;
    return null;
  }

  protected async changePassword(): Promise<void> {
    const problem = this.passwordProblem();
    this.passwordError.set(problem);
    if (problem) return;
    this.savingPassword.set(true);
    const result = await this.auth.changePassword(this.currentPassword, this.newPassword);
    this.savingPassword.set(false);
    if (result.error) {
      this.passwordError.set(result.error);
      return;
    }
    this.currentPassword = this.newPassword = this.confirmPassword = '';
    this.snackbar.show(this.i18n.t().settings.passwordChanged, { intent: 'success' });
  }

  protected connectedAt(app: ConnectedApp): string {
    return this.i18n.date(app.connectedAt);
  }
}
