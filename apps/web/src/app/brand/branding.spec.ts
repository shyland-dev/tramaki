import { TestBed } from '@angular/core/testing';
import { Title } from '@angular/platform-browser';
import { withBrandName as sharedWithBrandName, type Branding } from '@tramaki/shared';
import { I18n } from '../i18n/i18n';
import { BRANDING_KEY, BrandingService, branding, withBrandName } from './branding';

const ACME: Branding = {
  name: 'Wiki ACME',
  images: { logo: null, logoLight: null, icon: 'v1' },
};

describe('marca da instalação (ADR 0044)', () => {
  afterEach(() => {
    branding.set({ name: '', images: { logo: null, logoLight: null, icon: null } });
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
});
