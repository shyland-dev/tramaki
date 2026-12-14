import { ChangeDetectionStrategy, Component, inject, input, output, signal } from '@angular/core';
import { ButtonComponent, IconComponent } from '@shyland-dev/ui';
import type { SocialProvider } from '@tramaki/shared';
import { AuthService } from './auth.service';
import { I18n } from '../i18n/i18n';

const LABELS: Record<SocialProvider, string> = {
  github: 'GitHub',
  google: 'Google',
  microsoft: 'Microsoft',
};

// Um botão por provider ativo no server. Em erro, avisa o formulário pai.
@Component({
  selector: 'app-social-buttons',
  imports: [ButtonComponent, IconComponent],
  template: `
    <div class="shy-stack">
      @for (provider of providers(); track provider) {
        <button
          shyButton
          type="button"
          variant="outline"
          intent="neutral"
          [block]="true"
          [loading]="pending() === provider"
          (click)="signIn(provider)"
        >
          <shy-icon slot="start" [name]="provider" />
          {{ i18n.t().login.continueWith(labels[provider]) }}
        </button>
      }
    </div>
  `,
  styles: `
    .shy-stack {
      --shy-stack-gap: var(--shy-space-3);
    }
  `,
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class SocialButtons {
  private readonly auth = inject(AuthService);
  protected readonly i18n = inject(I18n);

  readonly providers = input.required<SocialProvider[]>();
  readonly redirect = input('/');
  readonly failed = output<string>();

  protected readonly labels = LABELS;
  protected readonly pending = signal<SocialProvider | null>(null);

  protected async signIn(provider: SocialProvider): Promise<void> {
    this.pending.set(provider);
    const { error } = await this.auth.signInSocial(provider, this.redirect());
    // Sem erro o navegador já está indo para o provider.
    if (error) {
      this.pending.set(null);
      this.failed.emit(error);
    }
  }
}
