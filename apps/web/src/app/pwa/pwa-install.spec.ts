import { TestBed } from '@angular/core/testing';
import { SnackbarService } from '@shyland-dev/ui';
import { isIos, isStandalone, listenForInstallPrompt, PwaInstall, SNOOZE_MS } from './pwa-install';

describe('isIos', () => {
  it('reconhece iPhone e iPad (inclusive o iPadOS que se apresenta como Mac)', () => {
    expect(
      isIos({ userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0)', maxTouchPoints: 5 }),
    ).toBe(true);
    expect(
      isIos({ userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15)', maxTouchPoints: 5 }),
    ).toBe(true);
    expect(
      isIos({ userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15)', maxTouchPoints: 0 }),
    ).toBe(false);
    expect(isIos({ userAgent: 'Mozilla/5.0 (Linux; Android 15)', maxTouchPoints: 5 })).toBe(false);
  });
});

describe('isStandalone', () => {
  it('detecta o app instalado pelo display-mode', () => {
    const win = (matches: boolean) =>
      ({ matchMedia: () => ({ matches }), navigator: {} }) as unknown as Window;
    expect(isStandalone(win(true))).toBe(true);
    expect(isStandalone(win(false))).toBe(false);
  });
});

describe('PwaInstall', () => {
  function setup(closedWith: 'action' | 'dismiss') {
    const snackbar = { show: vi.fn(() => ({ closed: Promise.resolve(closedWith) })) };
    TestBed.configureTestingModule({
      providers: [{ provide: SnackbarService, useValue: snackbar }],
    });
    const service = TestBed.inject(PwaInstall);
    const prompt = {
      preventDefault: vi.fn(),
      prompt: vi.fn(async () => undefined),
      userChoice: Promise.resolve({ outcome: 'accepted' as const }),
    };
    return { service, snackbar, prompt };
  }

  beforeAll(() => listenForInstallPrompt());

  beforeEach(() => {
    localStorage.clear();
    vi.useFakeTimers();
  });
  afterEach(() => vi.useRealTimers());

  it('sem pedido do navegador (e fora do iPhone) não mostra nada', async () => {
    const { service, snackbar } = setup('action');
    service.suggest();
    await vi.runAllTimersAsync();
    expect(service.mode()).toBeNull();
    expect(snackbar.show).not.toHaveBeenCalled();
  });

  it('com o pedido guardado, "Instalar" abre o diálogo nativo', async () => {
    const { service, snackbar, prompt } = setup('action');
    window.dispatchEvent(Object.assign(new Event('beforeinstallprompt'), prompt));
    expect(service.mode()).toBe('prompt');
    service.suggest();
    await vi.runAllTimersAsync();
    expect(snackbar.show).toHaveBeenCalledWith(
      expect.stringContaining('Instale o Tramaki'),
      expect.objectContaining({ action: { label: 'Instalar' } }),
    );
    expect(prompt.prompt).toHaveBeenCalled();
    expect(service.mode()).toBeNull();
  });

  it('quem dispensou não vê o aviso de novo por um tempo', async () => {
    const { service, snackbar, prompt } = setup('dismiss');
    window.dispatchEvent(Object.assign(new Event('beforeinstallprompt'), prompt));
    service.suggest();
    await vi.runAllTimersAsync();
    expect(prompt.prompt).not.toHaveBeenCalled();
    const at = Number(localStorage.getItem('tramaki.pwa-install.dismissed-at'));
    expect(Date.now() - at).toBeLessThan(SNOOZE_MS);
    snackbar.show.mockClear();
    TestBed.resetTestingModule();
    const again = setup('dismiss');
    again.service.suggest();
    await vi.runAllTimersAsync();
    expect(again.snackbar.show).not.toHaveBeenCalled();
  });
});
