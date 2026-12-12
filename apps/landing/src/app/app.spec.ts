import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { Meta, Title } from '@angular/platform-browser';
import { DOCUMENT } from '@angular/common';
import { Home } from './home/home';
import { EN } from './content/en';
import { PT_BR } from './content/pt-br';

async function render(content: typeof PT_BR) {
  TestBed.configureTestingModule({ providers: [provideRouter([])] });
  const fixture = TestBed.createComponent(Home);
  fixture.componentRef.setInput('content', content);
  await fixture.whenStable();
  return fixture;
}

describe('Landing', () => {
  it('renderiza o conteúdo em pt-BR com o CTA "em breve" desabilitado', async () => {
    const el = (await render(PT_BR)).nativeElement as HTMLElement;
    expect(el.querySelector('h1')?.textContent).toContain(PT_BR.hero.title);
    const cta = el.querySelector<HTMLButtonElement>('.hero-actions button');
    expect(cta?.textContent?.trim()).toBe('Em breve');
    expect(cta?.disabled).toBe(true);
    expect(el.querySelectorAll('shy-accordion-item').length).toBe(PT_BR.faq.items.length);
  });

  it('aplica title, description, canonical, hreflang e JSON-LD do idioma', async () => {
    await render(EN);
    const doc = TestBed.inject(DOCUMENT);
    expect(TestBed.inject(Title).getTitle()).toBe(EN.meta.title);
    expect(TestBed.inject(Meta).getTag('name="description"')?.content).toBe(EN.meta.description);
    expect(doc.documentElement.lang).toBe('en');
    expect(doc.querySelector('link[rel="canonical"]')?.getAttribute('href')).toBe(
      'https://tramaki.com/en/',
    );
    const hreflangs = [...doc.querySelectorAll('link[rel="alternate"][hreflang]')].map((l) =>
      l.getAttribute('hreflang'),
    );
    expect(hreflangs).toEqual(['pt-BR', 'en', 'x-default']);
    const ld = JSON.parse(doc.getElementById('ld-json')?.textContent ?? '{}');
    const faq = ld['@graph'].find((n: { '@type': string }) => n['@type'] === 'FAQPage');
    expect(faq.mainEntity).toHaveLength(EN.faq.items.length);
  });

  it('pt-BR e inglês têm a mesma estrutura de conteúdo', () => {
    expect(EN.how.steps.length).toBe(PT_BR.how.steps.length);
    expect(EN.features.items.map((f) => f.icon)).toEqual(PT_BR.features.items.map((f) => f.icon));
    expect(EN.faq.items.length).toBe(PT_BR.faq.items.length);
  });
});
