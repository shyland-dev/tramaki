import { DestroyRef, Injectable, inject } from '@angular/core';
import { SwUpdate, type VersionReadyEvent } from '@angular/service-worker';
import { type ShySnackbarRef, SnackbarService } from '@shyland-dev/ui';
import { filter } from 'rxjs';
import { I18n } from '../i18n/i18n';

/**
 * Avisos da PWA: versão nova pronta (o service worker baixou um deploy novo) e queda de conexão.
 * O app shell abre offline, mas a API e as sessões precisam de rede: o aviso deixa isso claro.
 */
/** Intervalo para a PWA conferir se saiu deploy novo. */
export const UPDATE_CHECK_MS = 30 * 60 * 1000;

@Injectable({ providedIn: 'root' })
export class PwaStatus {
  private readonly updates = inject(SwUpdate);
  private readonly snackbar = inject(SnackbarService);
  private readonly i18n = inject(I18n);
  private readonly destroyRef = inject(DestroyRef);
  private offlineToast: ShySnackbarRef | null = null;

  start(): void {
    if (this.updates.isEnabled) {
      const versions = this.updates.versionUpdates
        .pipe(filter((event): event is VersionReadyEvent => event.type === 'VERSION_READY'))
        .subscribe(() => void this.offerReload());
      // Cache corrompido ou versão apagada do servidor: só recarregar resolve.
      const broken = this.updates.unrecoverable.subscribe(() => location.reload());
      // A PWA instalada fica aberta por dias: confere deploy novo de tempos em tempos e ao voltar à aba.
      const check = () => void this.updates.checkForUpdate().catch(() => undefined);
      const timer = setInterval(check, UPDATE_CHECK_MS);
      const visible = () => document.visibilityState === 'visible' && check();
      document.addEventListener('visibilitychange', visible);
      this.destroyRef.onDestroy(() => {
        versions.unsubscribe();
        broken.unsubscribe();
        clearInterval(timer);
        document.removeEventListener('visibilitychange', visible);
      });
    }

    const offline = () => this.showOffline();
    const online = () => this.showOnline();
    window.addEventListener('offline', offline);
    window.addEventListener('online', online);
    this.destroyRef.onDestroy(() => {
      window.removeEventListener('offline', offline);
      window.removeEventListener('online', online);
    });
    if (!navigator.onLine) this.showOffline();
  }

  private async offerReload(): Promise<void> {
    const t = this.i18n.t().pwa;
    const ref = this.snackbar.show(t.newVersion, {
      id: 'pwa-update',
      action: { label: t.update },
      duration: 0,
    });
    if ((await ref.closed) === 'action') {
      await this.updates.activateUpdate();
      location.reload();
    }
  }

  private showOffline(): void {
    this.offlineToast = this.snackbar.show(this.i18n.t().pwa.offline, {
      id: 'pwa-connection',
      intent: 'warning',
      duration: 0,
    });
  }

  private showOnline(): void {
    if (!this.offlineToast) return;
    this.offlineToast.update({
      message: this.i18n.t().pwa.online,
      intent: 'success',
      duration: 4000,
    });
    this.offlineToast = null;
  }
}
