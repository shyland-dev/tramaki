import { ChangeDetectionStrategy, Component, computed, input, output } from '@angular/core';
import { ButtonComponent, IconComponent, TooltipDirective } from '@shyland-dev/ui';
import type { LiveSession } from './live-session';

/** Faixa da sessão ao vivo: quem está editando, estado da conexão e o botão de finalizar. */
@Component({
  selector: 'app-live-bar',
  imports: [ButtonComponent, IconComponent, TooltipDirective],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="badge" [class.offline]="live().status() !== 'live'">
      <span class="dot" aria-hidden="true"></span>
      <span class="label">{{ statusLabel() }}</span>
    </div>
    <ul class="peers" [attr.aria-label]="peersLabel()">
      @for (peer of live().peers(); track peer.clientId) {
        <li
          class="peer"
          [style.background-color]="peer.color"
          [shyTooltip]="peer.self ? peer.name + ' (você)' : peer.name"
        >
          <span aria-hidden="true">{{ initial(peer.name) }}</span>
          <span class="shy-sr-only">{{ peer.self ? peer.name + ' (você)' : peer.name }}</span>
        </li>
      }
    </ul>
    <p class="hint shy-small">{{ hint() }}</p>
    @if (canFinalize()) {
      <button
        shyButton
        type="button"
        size="sm"
        class="tramaki-compact finalize"
        title="Finalizar a sessão e gerar a revisão"
        [loading]="finalizing()"
        (click)="finalize.emit()"
      >
        <shy-icon slot="start" name="check-lg" />
        <span class="tramaki-wide-label">Finalizar sessão</span>
      </button>
    }
  `,
  styles: `
    :host {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      column-gap: var(--shy-space-3);
      row-gap: var(--shy-space-2);
      margin-block-end: var(--shy-space-3);
      padding-block-start: var(--shy-space-2);
      padding-block-end: var(--shy-space-2);
      padding-inline-start: var(--shy-space-3);
      padding-inline-end: var(--shy-space-3);
      background-color: var(--shy-color-primary-soft);
      color: var(--shy-color-on-primary-soft);
      border-start-start-radius: var(--shy-radius-md);
      border-start-end-radius: var(--shy-radius-md);
      border-end-start-radius: var(--shy-radius-md);
      border-end-end-radius: var(--shy-radius-md);
    }
    .badge {
      display: inline-flex;
      align-items: center;
      column-gap: var(--shy-space-2);
      font-weight: var(--shy-weight-bold);
    }
    .dot {
      inline-size: calc(var(--shy-responsive-unit) * 4);
      block-size: calc(var(--shy-responsive-unit) * 4);
      background-color: var(--shy-color-success-text);
      border-start-start-radius: var(--shy-radius-full);
      border-start-end-radius: var(--shy-radius-full);
      border-end-start-radius: var(--shy-radius-full);
      border-end-end-radius: var(--shy-radius-full);
    }
    .offline .dot {
      background-color: var(--shy-color-danger-text);
    }
    .peers {
      display: flex;
      margin-block-start: 0;
      margin-block-end: 0;
      padding-inline-start: 0;
      list-style-type: none;
    }
    .peer {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      inline-size: var(--shy-size-control-sm);
      block-size: var(--shy-size-control-sm);
      margin-inline-end: calc(var(--shy-responsive-unit) * -2);
      color: #fff;
      font-weight: var(--shy-weight-bold);
      border-width: var(--shy-border-width);
      border-style: solid;
      border-color: var(--shy-color-surface);
      border-start-start-radius: var(--shy-radius-full);
      border-start-end-radius: var(--shy-radius-full);
      border-end-start-radius: var(--shy-radius-full);
      border-end-end-radius: var(--shy-radius-full);
    }
    .hint {
      flex-grow: 1;
      flex-shrink: 1;
      flex-basis: 0;
      min-inline-size: calc(var(--shy-responsive-unit) * 80);
      margin-block-start: 0;
      margin-block-end: 0;
    }
    /* Celular em pé: a explicação desce para uma linha própria, abaixo do estado e do botão. */
    @media (max-aspect-ratio: 3/5) {
      .hint {
        flex-basis: 100%;
        order: 1;
      }
    }
  `,
})
export class LiveBar {
  readonly live = input.required<LiveSession>();
  readonly canFinalize = input(false);
  readonly finalizing = input(false);
  readonly finalize = output();

  protected readonly statusLabel = computed(() => {
    const status = this.live().status();
    if (status === 'live') return 'Ao vivo';
    return status === 'connecting' ? 'Conectando…' : 'Sem conexão';
  });

  protected readonly peersLabel = computed(() => {
    const count = this.live().peers().length;
    return count === 1 ? '1 pessoa na sessão' : `${count} pessoas na sessão`;
  });

  protected readonly hint = computed(() => {
    const live = this.live();
    if (live.status() === 'offline')
      return 'Suas edições ficam guardadas neste aparelho e entram quando a conexão voltar.';
    if (live.pending() > 0) return 'Enviando edições…';
    return 'Tudo o que vocês escrevem se junta na hora e fica salvo. Finalize para gerar a revisão.';
  });

  protected initial(name: string): string {
    return name.trim().charAt(0).toUpperCase() || '?';
  }
}
