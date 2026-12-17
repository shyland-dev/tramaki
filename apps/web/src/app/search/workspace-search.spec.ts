import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import type { SearchHit } from '@tramaki/shared';
import { CurrentWorkspace } from '../workspaces/current-workspace';
import { WorkspaceSearch } from './workspace-search';

const HIT: SearchHit = {
  pageId: 'p1',
  spaceId: 's1',
  title: 'Instalação no Windows',
  snippet: 'Passo de instalação com a VPN.',
};

/** Opção "Significado", pelo texto visível (que é o nome acessível). */
const meaningOption = (el: HTMLElement) =>
  [...el.querySelectorAll('shy-segmented-item')].find((item) =>
    item.textContent.includes('Significado'),
  );

describe('WorkspaceSearch', () => {
  let urls: string[];
  let semanticSearch: boolean;

  beforeEach(() => {
    urls = [];
    semanticSearch = false;
    vi.stubGlobal('fetch', async (url: string) => {
      // A config pública diz se o server tem a busca semântica (ADR 0027).
      if (url === '/api/auth-config') return new Response(JSON.stringify({ semanticSearch }));
      urls.push(url);
      return new Response(JSON.stringify([HIT]));
    });
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  async function render(params: { q?: string; stage?: string; mode?: string } = {}) {
    TestBed.configureTestingModule({
      imports: [WorkspaceSearch],
      providers: [
        provideRouter([]),
        {
          provide: CurrentWorkspace,
          useValue: {
            detail: signal({ id: 'ws1', slug: 'docs', name: 'Docs' }),
            publishedOnly: signal(false),
          },
        },
      ],
    });
    const fixture = TestBed.createComponent(WorkspaceSearch);
    if (params.q) fixture.componentRef.setInput('q', params.q);
    if (params.stage) fixture.componentRef.setInput('stage', params.stage);
    if (params.mode) fixture.componentRef.setInput('mode', params.mode);
    await fixture.whenStable();
    await new Promise((resolve) => setTimeout(resolve));
    await fixture.whenStable();
    return { fixture, el: fixture.nativeElement as HTMLElement };
  }

  it('busca o texto da URL e marca as palavras no trecho, sem acento', async () => {
    const { el } = await render({ q: 'instalacao' });
    expect(urls).toEqual(['/api/workspaces/ws1/search?q=instalacao&stage=staging&mode=text']);
    expect(el.querySelector('.card-title')?.getAttribute('href')).toBe('/w/docs/p/p1');
    expect(Array.from(el.querySelectorAll('mark')).map((mark) => mark.textContent)).toEqual([
      'instalação',
    ]);
  });

  it('na Produção, o resultado abre a versão publicada', async () => {
    const { el } = await render({ q: 'vpn', stage: 'production' });
    expect(urls).toEqual(['/api/workspaces/ws1/search?q=vpn&stage=production&mode=text']);
    expect(el.querySelector('.card-title')?.getAttribute('href')).toBe('/w/docs/p/p1/prod');
  });

  it('com menos de 2 letras não busca; digitar atualiza a URL depois de uma pausa', async () => {
    const { fixture, el } = await render();
    expect(urls).toEqual([]);
    const navigate = vi.spyOn(TestBed.inject(Router), 'navigate').mockResolvedValue(true);
    vi.useFakeTimers();
    const input = el.querySelector('input')!;
    input.value = 'guia';
    input.dispatchEvent(new Event('input'));
    fixture.detectChanges();
    expect(navigate).not.toHaveBeenCalled();
    vi.advanceTimersByTime(300);
    expect(navigate).toHaveBeenCalledWith([], {
      queryParams: { q: 'guia' },
      queryParamsHandling: 'merge',
      replaceUrl: true,
    });
  });

  it('busca por significado quando o server tem o modelo, sem marcar palavras', async () => {
    semanticSearch = true;
    const { el } = await render({ q: 'como peço férias', mode: 'semantic' });
    expect(urls.at(-1)).toBe(
      '/api/workspaces/ws1/search?q=como+pe%C3%A7o+f%C3%A9rias&stage=staging&mode=semantic',
    );
    expect(meaningOption(el)?.querySelector('input')?.checked).toBe(true);
    expect(el.querySelectorAll('mark')).toHaveLength(0);
  });

  it('sem o modelo no server, esconde o tipo de busca e usa palavras', async () => {
    const { el } = await render({ q: 'férias', mode: 'semantic' });
    expect(meaningOption(el)).toBeUndefined();
    expect(urls).toEqual(['/api/workspaces/ws1/search?q=f%C3%A9rias&stage=staging&mode=text']);
  });
});
