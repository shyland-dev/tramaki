import { ChangeDetectionStrategy, Component, computed, input, inject } from '@angular/core';
import { TooltipDirective } from '@shyland-dev/ui';
import type { LiveSession } from './live-session';
import { I18n } from '../i18n/i18n';

/** Faixa da sessão ao vivo: quem está aqui e o estado da conexão. */
@Component({
  selector: 'app-live-bar',
  imports: [TooltipDirective],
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
          [shyTooltip]="peer.self ? i18n.t().live.you(peer.name) : peer.name"
        >
          <span aria-hidden="true">{{ initial(peer.name) }}</span>
          <span class="shy-sr-only">{{
            peer.self ? i18n.t().live.you(peer.name) : peer.name
          }}</span>
        </li>
      }
    </ul>
    <p class="hint shy-small">{{ hint() }}</p>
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
      color: var(--tramaki-on-person);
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
    @media (max-aspect-ratio: 3/5),
      (pointer: coarse) and (max-device-aspect-ratio: 3/5) and (max-aspect-ratio: 3/2) {
      .hint {
        flex-basis: 100%;
        order: 1;
      }
    }
  `,
})
export class LiveBar {
  protected readonly i18n = inject(I18n);
  readonly live = input.required<LiveSession>();

  protected readonly statusLabel = computed(() => {
    const t = this.i18n.t().live;
    const status = this.live().status();
    if (status === 'live') return t.live;
    return status === 'connecting' ? t.connecting : t.offline;
  });

  protected readonly peersLabel = computed(() => {
    return this.i18n.t().live.peers(this.live().peers().length);
  });

  protected readonly hint = computed(() => {
    const t = this.i18n.t().live;
    const live = this.live();
    if (live.status() === 'offline') return t.offlineHint;
    if (live.pending() > 0) return t.sending;
    if (live.readOnly) return t.watching;
    return t.saved;
  });

  protected initial(name: string): string {
    return name.trim().charAt(0).toUpperCase() || '?';
  }
}
