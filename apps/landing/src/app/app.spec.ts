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
  it.each([
    {
      content: PT_BR,
      cta: 'Instalar no seu servidor',
      guide: 'self-host.md',
      hint: 'Grátis, com Docker. A versão cloud chega em breve.',
      answer: 'Sim, na versão self-host',
      soon: 'Em breve',
    },
    {
      content: EN,
      cta: 'Install on your server',
      guide: 'self-host.en.md',
      hint: 'Free, with Docker. The cloud version is coming soon.',
      answer: 'Yes, you can self-host it today',
      soon: 'Coming soon',
    },
  ])(
    'em $content.lang, o CTA leva ao guia de instalação e só a cloud fica para depois',
    async ({ content, cta, guide, hint, answer, soon }) => {
      const el = (await render(content)).nativeElement as HTMLElement;
      expect(el.querySelector('h1')?.textContent).toContain(content.hero.title);
      const link = el.querySelector<HTMLAnchorElement>('.hero-actions a');
      expect(link?.textContent?.trim()).toBe(cta);
      expect(link?.getAttribute('href')).toBe(
        `https://github.com/shyland-dev/tramaki/blob/HEAD/docs/${guide}`,
      );
      const hintId = link?.getAttribute('aria-describedby');
      expect(el.querySelector(`#${hintId}`)?.textContent).toBe(hint);
      expect(content.faq.items.at(-1)?.answer).toContain(answer);
      const badges = [...el.querySelectorAll('.plan shy-badge')].map((b) => b.textContent?.trim());
      expect(badges).toEqual([content.plans.items[0]?.badge, soon]);
      expect(badges[0]).not.toBe(soon);
      expect(el.querySelectorAll('shy-accordion-item').length).toBe(content.faq.items.length);
    },
  );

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

  it('o X do menu lateral fecha o painel', async () => {
    // O jsdom não implementa <dialog>; a lib usa show()/close().
    const proto = HTMLDialogElement.prototype as Partial<HTMLDialogElement>;
    proto.show ??= function (this: HTMLDialogElement) {
      this.setAttribute('open', '');
    };
    proto.close ??= function (this: HTMLDialogElement) {
      this.removeAttribute('open');
    };
    const fixture = await render(PT_BR);
    const el = fixture.nativeElement as HTMLElement;
    el.querySelector<HTMLButtonElement>('.menu-button')?.click();
    await fixture.whenStable();
    const close = document.querySelector<HTMLButtonElement>('shy-drawer button.close');
    expect(close).not.toBeNull();
    close?.click();
    await new Promise((resolve) => setTimeout(resolve, 600));
    await fixture.whenStable();
    expect(document.querySelector('shy-drawer')).toBeNull();
  });

  it('pt-BR e inglês têm a mesma estrutura de conteúdo', () => {
    expect(EN.how.steps.length).toBe(PT_BR.how.steps.length);
    expect(EN.features.items.map((f) => f.icon)).toEqual(PT_BR.features.items.map((f) => f.icon));
    expect(EN.faq.items.length).toBe(PT_BR.faq.items.length);
  });
});
