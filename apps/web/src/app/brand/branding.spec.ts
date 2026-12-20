import { TestBed } from '@angular/core/testing';
import { Title } from '@angular/platform-browser';
import type { RouterStateSnapshot } from '@angular/router';
import {
  DEFAULT_BRANDING,
  withBrandName as sharedWithBrandName,
  type Branding,
} from '@tramaki/shared';
import { I18n } from '../i18n/i18n';
import { BrandTitleStrategy, routeTitle } from './brand-title';
import {
  BRANDING_KEY,
  BrandingService,
  PALETTE_STYLE_ID,
  DEFAULT_BRANDING as WEB_DEFAULT_BRANDING,
  branding,
  withBrandName,
} from './branding';

const ACME: Branding = {
  ...DEFAULT_BRANDING,
  name: 'Wiki ACME',
  images: { logo: null, logoLight: null, icon: 'v1' },
};

describe('marca da instalação (ADR 0044)', () => {
  afterEach(() => {
    branding.set(DEFAULT_BRANDING);
    localStorage.clear();
  });

  it('troca o nome como o shared, que o server usa', () => {
    for (const text of [
      'Instale o Tramaki.',
      'Tramaki-Webhook',
      'github.com/shyland-dev/tramaki',
      'Saiu o Tramaki 0.2!',
    ])
      expect(withBrandName(text, 'X$&')).toBe(sharedWithBrandName(text, 'X$&'));
  });

  it('os textos levam o nome da marca, mas o conteúdo passado a eles não muda', () => {
    const i18n = TestBed.inject(I18n);
    expect(i18n.t().pwa.installed).toContain('Tramaki');
    TestBed.inject(BrandingService).apply(ACME);
    expect(i18n.t().pwa.installed).toContain('Wiki ACME');
    expect(i18n.t().pwa.installed).not.toContain('Tramaki');
    // Parâmetro com "Tramaki" (um título, por exemplo) fica como veio.
    expect(i18n.t().footer.released('Tramaki 2')).toBe('Saiu o Wiki ACME Tramaki 2.');
    // Função sem o nome no texto não é embrulhada.
    expect(i18n.t().footer.server).toBe(i18n.t().footer.server);
    expect(JSON.parse(localStorage.getItem(BRANDING_KEY)!)).toEqual(ACME);
  });

  it('título da aba e ícone seguem a marca', async () => {
    const icon = document.createElement('link');
    icon.rel = 'icon';
    icon.href = 'brand/favicon.svg';
    document.head.append(icon);
    const service = TestBed.inject(BrandingService);
    service.setTitle('Busca · Tramaki', 'Tramaki: plano');
    TestBed.tick();
    expect(TestBed.inject(Title).getTitle()).toBe('Tramaki: plano · Busca · Tramaki');
    service.apply(ACME);
    TestBed.tick();
    // O nome da página é conteúdo e fica; o do produto troca.
    expect(TestBed.inject(Title).getTitle()).toBe('Tramaki: plano · Busca · Wiki ACME');
    expect(icon.getAttribute('href')).toBe('/api/branding/icon?v=v1');
    icon.remove();
  });

  it('título da rota segue o idioma e a marca', () => {
    const i18n = TestBed.inject(I18n);
    i18n.set('pt-BR');
    const strategy = TestBed.inject(BrandTitleStrategy);
    vi.spyOn(strategy, 'buildTitle').mockReturnValue(routeTitle('search'));
    strategy.updateTitle({} as RouterStateSnapshot);
    TestBed.tick();
    const title = TestBed.inject(Title);
    expect(title.getTitle()).toBe('Busca · Tramaki');
    // Trocar o idioma troca o título na hora, sem navegar.
    i18n.set('en');
    TestBed.tick();
    expect(title.getTitle()).toBe('Search · Tramaki');
    TestBed.inject(BrandingService).apply(ACME);
    TestBed.tick();
    expect(title.getTitle()).toBe('Search · Wiki ACME');
    i18n.set('pt-BR');
  });

  it('paleta: a salva e a prévia vão para o <style>', () => {
    const service = TestBed.inject(BrandingService);
    service.apply({ ...ACME, css: ':root{--shy-color-bg:#101010}', themeColor: '#101010' });
    TestBed.tick();
    const style = () => document.getElementById(PALETTE_STYLE_ID)?.textContent;
    expect(style()).toBe(':root{--shy-color-bg:#101010}');
    service.preview(':root{--shy-color-bg:#202020}');
    TestBed.tick();
    expect(style()).toBe(':root{--shy-color-bg:#202020}');
    service.preview(null);
    TestBed.tick();
    expect(style()).toBe(':root{--shy-color-bg:#101010}');
  });

  it('a padrão do web é a mesma do shared', () => {
    expect(WEB_DEFAULT_BRANDING).toEqual(DEFAULT_BRANDING);
  });
});
