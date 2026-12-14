import { TestBed } from '@angular/core/testing';
import { SnackbarService } from '@shyland-dev/ui';
import type { UpdateInfo } from '@tramaki/shared';
import { AppFooter, NOTIFIED_RELEASE_KEY } from './app-footer';

const RELEASE = {
  version: '0.2.0',
  url: 'https://github.com/shyland-dev/tramaki/releases/tag/v0.2.0',
  publishedAt: '2026-12-20T00:00:00Z',
};

describe('AppFooter', () => {
  const show = vi.fn(() => ({ closed: Promise.resolve('dismiss') }));

  async function render(info: UpdateInfo) {
    vi.stubGlobal('fetch', async () => new Response(JSON.stringify(info)));
    TestBed.configureTestingModule({
      imports: [AppFooter],
      providers: [{ provide: SnackbarService, useValue: { show } }],
    });
    const fixture = TestBed.createComponent(AppFooter);
    await fixture.whenStable();
    await new Promise((resolve) => setTimeout(resolve));
    await fixture.whenStable();
    return fixture.nativeElement as HTMLElement;
  }

  beforeEach(() => {
    show.mockClear();
    localStorage.clear();
  });
  afterEach(() => vi.unstubAllGlobals());

  it('mostra a versão e o build do web', async () => {
    const el = await render({ current: 'dev', latest: null });
    expect(el.textContent).toContain('Tramaki dev · build local');
    expect(el.querySelector('.update')).toBeNull();
    expect(show).not.toHaveBeenCalled();
  });

  it('com release nova: link no rodapé e aviso uma vez só por versão', async () => {
    const el = await render({ current: '0.1.0', latest: RELEASE });
    expect(el.querySelector('.update')?.getAttribute('href')).toBe(RELEASE.url);
    expect(el.querySelector('.update')?.textContent).toContain('Nova versão 0.2.0 disponível');
    expect(show).toHaveBeenCalledTimes(1);
    expect(localStorage.getItem(NOTIFIED_RELEASE_KEY)).toBe('0.2.0');

    TestBed.resetTestingModule();
    await render({ current: '0.1.0', latest: RELEASE });
    expect(show).toHaveBeenCalledTimes(1);
  });
});
