import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { SnackbarService } from '@shyland-dev/ui';
import { AUTH_CLIENT } from '../auth/auth-client';
import { fakeAuthClient } from '../auth/testing';
import { Settings } from '../settings/settings';
import { I18n } from './i18n';
import { browserLocale, storedLocale } from './locale';

describe('idioma (ADR 0020)', () => {
  const languages = (value: string[]) =>
    Object.defineProperty(navigator, 'languages', { value, configurable: true });

  afterEach(() => {
    languages(['pt-BR']);
    localStorage.removeItem('tramaki.locale');
    document.documentElement.lang = 'pt-BR';
    vi.unstubAllGlobals();
  });

  it('padrão vem do navegador: pt* é pt-BR, o resto é inglês', () => {
    expect(browserLocale()).toBe('pt-BR');
    languages(['pt-PT', 'en']);
    expect(browserLocale()).toBe('pt-BR');
    languages(['es-ES', 'pt-BR']);
    expect(browserLocale()).toBe('en');
  });

  it('a escolha fica no aparelho, muda o <html lang> e valor estranho é ignorado', () => {
    const i18n = TestBed.inject(I18n);
    i18n.set('en');
    expect(storedLocale()).toBe('en');
    expect(document.documentElement.lang).toBe('en');
    expect(i18n.t().settings.title).toBe('Settings');
    // Voltar ao idioma do navegador limpa a chave.
    i18n.set('pt-BR');
    expect(localStorage.getItem('tramaki.locale')).toBeNull();
    localStorage.setItem('tramaki.locale', 'klingon');
    expect(storedLocale()).toBe('pt-BR');
  });

  it('datas saem no idioma atual', () => {
    const i18n = TestBed.inject(I18n);
    expect(i18n.date('2026-12-14T12:00:00Z')).toBe('14/12/2026');
    i18n.set('en');
    expect(i18n.date('2026-12-14T12:00:00Z')).toBe('12/14/26');
  });

  it('Configurações trocam para inglês na hora, sem recarregar', async () => {
    vi.stubGlobal('fetch', async () => new Response(JSON.stringify({ mcpUrl: null, apps: [] })));
    TestBed.configureTestingModule({
      imports: [Settings],
      providers: [
        provideRouter([]),
        { provide: AUTH_CLIENT, useValue: fakeAuthClient().client },
        { provide: SnackbarService, useValue: { show: vi.fn() } },
      ],
    });
    const fixture = TestBed.createComponent(Settings);
    await fixture.whenStable();
    const el = fixture.nativeElement as HTMLElement;
    expect(el.querySelector('h1')?.textContent).toBe('Configurações');

    const english = [...el.querySelectorAll<HTMLButtonElement>('[role="radio"]')].find((b) =>
      b.textContent?.includes('English'),
    )!;
    english.click();
    await fixture.whenStable();
    expect(el.querySelector('h1')?.textContent).toBe('Settings');
    expect(english.getAttribute('aria-checked')).toBe('true');
    expect(el.textContent).toContain('Font size');
    expect(document.documentElement.lang).toBe('en');
  });
});
