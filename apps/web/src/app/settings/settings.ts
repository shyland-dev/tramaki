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
} from '@shyland-dev/ui';
import type { ConnectedApp } from '@tramaki/shared';
import { ConnectedAppsStore } from '../agents/connected-apps';
import { AuthService, MIN_PASSWORD } from '../auth/auth.service';
import { ThemeSwitch } from '../brand/theme-switch';
import { FONT_SCALES, setFontScale, storedFontScale, type FontScale } from './font-scale';

/**
 * /settings (#160): ajustes da pessoa, valem em todos os workspaces. Aparência (tema e tamanho da
 * fonte, guardados no aparelho), conta (troca de senha) e os agentes de IA autorizados.
 * Integrações (GitHub, Jira, Bitbucket) e idioma entram depois, com ADR.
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
  ],
  templateUrl: './settings.html',
  styleUrl: './settings.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class Settings {
  protected readonly auth = inject(AuthService);
  private readonly snackbar = inject(SnackbarService);
  protected readonly apps = inject(ConnectedAppsStore);

  protected readonly fontScales = FONT_SCALES;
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

  /** Mensagem do que falta no formulário de senha; null quando pode enviar. */
  protected passwordProblem(): string | null {
    if (!this.currentPassword || !this.newPassword) return 'Preencha a senha atual e a nova.';
    if (this.newPassword.length < MIN_PASSWORD)
      return `A nova senha precisa de pelo menos ${MIN_PASSWORD} caracteres.`;
    if (this.newPassword !== this.confirmPassword)
      return 'A confirmação não bate com a nova senha.';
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
    this.snackbar.show('Senha alterada. Os outros aparelhos precisam entrar de novo.', {
      intent: 'success',
    });
  }

  protected connectedAt(app: ConnectedApp): string {
    return new Date(app.connectedAt).toLocaleDateString('pt-BR');
  }
}
