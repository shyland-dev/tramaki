import { DestroyRef, Injectable, inject } from '@angular/core';
import { SwUpdate, type VersionReadyEvent } from '@angular/service-worker';
import { type ShySnackbarRef, SnackbarService } from '@shyland-dev/ui';
import { filter } from 'rxjs';

/**
 * Avisos da PWA: versão nova pronta (o service worker baixou um deploy novo) e queda de conexão.
 * O app shell abre offline, mas a API e as sessões precisam de rede: o aviso deixa isso claro.
 */
@Injectable({ providedIn: 'root' })
export class PwaStatus {
  private readonly updates = inject(SwUpdate);
  private readonly snackbar = inject(SnackbarService);
  private readonly destroyRef = inject(DestroyRef);
  private offlineToast: ShySnackbarRef | null = null;

  start(): void {
    if (this.updates.isEnabled) {
      const versions = this.updates.versionUpdates
        .pipe(filter((event): event is VersionReadyEvent => event.type === 'VERSION_READY'))
        .subscribe(() => void this.offerReload());
      // Cache corrompido ou versão apagada do servidor: só recarregar resolve.
      const broken = this.updates.unrecoverable.subscribe(() => location.reload());
      this.destroyRef.onDestroy(() => {
        versions.unsubscribe();
        broken.unsubscribe();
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
    const ref = this.snackbar.show('Nova versão do Tramaki disponível.', {
      id: 'pwa-update',
      action: { label: 'Atualizar' },
      duration: 0,
    });
    if ((await ref.closed) === 'action') {
      await this.updates.activateUpdate();
      location.reload();
    }
  }

  private showOffline(): void {
    this.offlineToast = this.snackbar.show(
      'Sem conexão. O que você editar fica nesta aba e é enviado quando a rede voltar: não feche a aba.',
      { id: 'pwa-connection', intent: 'warning', duration: 0 },
    );
  }

  private showOnline(): void {
    if (!this.offlineToast) return;
    this.offlineToast.update({
      message: 'Conexão restabelecida.',
      intent: 'success',
      duration: 4000,
    });
    this.offlineToast = null;
  }
}
