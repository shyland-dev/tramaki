import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  inject,
  input,
  signal,
} from '@angular/core';
import { Router } from '@angular/router';
import { ButtonComponent, IconComponent } from '@shyland-dev/ui';
import { AuthFrame } from '../auth/auth-frame';
import { safeRedirect } from '../auth/guards';

/**
 * Tela "Sem conexão": o app shell abriu do cache, mas a sessão não pôde ser conferida.
 * Volta sozinha para a rota de origem quando a rede volta (ou pelo botão).
 */
@Component({
  selector: 'app-offline',
  imports: [AuthFrame, ButtonComponent, IconComponent],
  template: `
    <app-auth-frame>
      <shy-icon class="icon" name="wifi-off" />
      <h1 class="shy-h2">Sem conexão</h1>
      <span class="tramaki-thread thread" aria-hidden="true"></span>
      <p class="lead">
        Não foi possível falar com o servidor do Tramaki. Confira a internet ou a VPN: assim que a
        conexão voltar, você volta para onde estava.
      </p>
      <button shyButton type="button" [block]="true" [loading]="retrying()" (click)="retry()">
        <shy-icon slot="start" name="arrow-clockwise" />
        Tentar de novo
      </button>
    </app-auth-frame>
  `,
  styleUrl: '../auth/auth-page.css',
  styles: `
    .icon {
      --shy-icon-size: calc(var(--shy-responsive-unit) * 16);
      color: var(--shy-color-text-muted);
      margin-block-end: var(--shy-space-4);
    }
  `,
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class Offline {
  private readonly router = inject(Router);
  readonly redirect = input<string>();
  readonly retrying = signal(false);

  constructor() {
    const online = () => void this.retry();
    window.addEventListener('online', online);
    inject(DestroyRef).onDestroy(() => window.removeEventListener('online', online));
  }

  async retry(): Promise<void> {
    this.retrying.set(true);
    // O authGuard confere a sessão de novo; se ainda estiver sem rede, ele volta para cá.
    await this.router.navigateByUrl(safeRedirect(this.redirect()), { replaceUrl: true });
    this.retrying.set(false);
  }
}
