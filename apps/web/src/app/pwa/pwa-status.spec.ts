import { TestBed } from '@angular/core/testing';
import { SwUpdate, type VersionEvent } from '@angular/service-worker';
import { SnackbarService } from '@shyland-dev/ui';
import { Subject } from 'rxjs';
import { PwaStatus, UPDATE_CHECK_MS } from './pwa-status';

function setup(closedWith: 'action' | 'dismiss' = 'dismiss') {
  const versionUpdates = new Subject<VersionEvent>();
  const updates = {
    isEnabled: true,
    versionUpdates,
    unrecoverable: new Subject(),
    activateUpdate: vi.fn(async () => true),
    checkForUpdate: vi.fn(async () => false),
  };
  const update = vi.fn();
  const snackbar = {
    show: vi.fn(() => ({ dismiss: vi.fn(), update, closed: Promise.resolve(closedWith) })),
  };
  TestBed.configureTestingModule({
    providers: [
      { provide: SwUpdate, useValue: updates },
      { provide: SnackbarService, useValue: snackbar },
    ],
  });
  TestBed.inject(PwaStatus).start();
  return { versionUpdates, updates, snackbar, update };
}

const versionReady = {
  type: 'VERSION_READY',
  currentVersion: { hash: 'a' },
  latestVersion: { hash: 'b' },
} as const;

describe('PwaStatus', () => {
  it('avisa da versão nova e não recarrega se a pessoa fechar o aviso', async () => {
    const { versionUpdates, updates, snackbar } = setup('dismiss');
    versionUpdates.next({ type: 'VERSION_DETECTED', version: { hash: 'b' } });
    expect(snackbar.show).not.toHaveBeenCalled();
    versionUpdates.next(versionReady);
    await Promise.resolve();
    expect(snackbar.show).toHaveBeenCalledWith(
      'Nova versão do Tramaki disponível.',
      expect.objectContaining({ action: { label: 'Atualizar' } }),
    );
    expect(updates.activateUpdate).not.toHaveBeenCalled();
  });

  it('mostra a queda de conexão e a volta no mesmo aviso', () => {
    const { snackbar, update } = setup();
    window.dispatchEvent(new Event('offline'));
    expect(snackbar.show).toHaveBeenCalledWith(
      expect.stringContaining('Sem conexão'),
      expect.objectContaining({ id: 'pwa-connection', intent: 'warning' }),
    );
    window.dispatchEvent(new Event('online'));
    expect(update).toHaveBeenCalledWith(expect.objectContaining({ intent: 'success' }));
  });

  it('confere deploy novo de tempos em tempos e ao voltar para a aba', () => {
    vi.useFakeTimers();
    try {
      const { updates } = setup();
      expect(updates.checkForUpdate).not.toHaveBeenCalled();
      vi.advanceTimersByTime(UPDATE_CHECK_MS);
      expect(updates.checkForUpdate).toHaveBeenCalledTimes(1);
      document.dispatchEvent(new Event('visibilitychange'));
      expect(updates.checkForUpdate).toHaveBeenCalledTimes(2);
    } finally {
      vi.useRealTimers();
    }
  });
});
