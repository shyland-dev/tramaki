import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import type { PublishedPage } from '@tramaki/shared';
import { CurrentWorkspace } from '../workspaces/current-workspace';
import { WorkspaceProduction } from './workspace-production';

function published(title: string, spaceId: string, spaceName: string): PublishedPage {
  return {
    pageId: `p-${title}`,
    title,
    slug: title.toLowerCase(),
    spaceId,
    spaceName,
    revisionNumber: 2,
    publishedAt: '2026-12-14T10:00:00.000Z',
    approvedByName: 'Ana',
  };
}

describe('WorkspaceProduction', () => {
  let body: PublishedPage[];

  beforeEach(() => {
    vi.stubGlobal('fetch', async () => new Response(JSON.stringify(body)));
  });
  afterEach(() => vi.unstubAllGlobals());

  async function render() {
    TestBed.configureTestingModule({
      imports: [WorkspaceProduction],
      providers: [
        provideRouter([]),
        {
          provide: CurrentWorkspace,
          useValue: {
            detail: signal({ id: 'ws1', slug: 'docs', name: 'Docs' }),
            publishedOnly: signal(false),
            changes: { pages: signal(0), promotions: signal(0) },
          },
        },
      ],
    });
    const fixture = TestBed.createComponent(WorkspaceProduction);
    await fixture.whenStable();
    await new Promise((resolve) => setTimeout(resolve));
    await fixture.whenStable();
    return { fixture, el: fixture.nativeElement as HTMLElement };
  }

  it('agrupa as páginas oficiais por space e filtra sem acento', async () => {
    body = [
      published('Arquitetura', 's2', 'Engenharia'),
      published('Instalação', 's1', 'Guia'),
      published('Uso', 's1', 'Guia'),
    ];
    const { fixture, el } = await render();

    const spaces = [...el.querySelectorAll('.space-name')].map((h) => h.textContent);
    expect(spaces).toHaveLength(2);
    expect(el.querySelectorAll('.item')).toHaveLength(3);
    expect(el.querySelector('.item')?.getAttribute('href')).toBe('/w/docs/p/p-Arquitetura/prod');
    expect(el.textContent).toContain('aprovada por Ana');

    const input = el.querySelector<HTMLInputElement>('#production-search')!;
    input.value = 'instalacao';
    input.dispatchEvent(new Event('input'));
    await fixture.whenStable();
    expect([...el.querySelectorAll('.item-title')].map((t) => t.textContent)).toEqual([
      'Instalação',
    ]);
  });

  it('sem nada publicado, explica como uma página chega a ser publicada', async () => {
    body = [];
    const { el } = await render();
    expect(el.textContent).toContain('Nada publicado ainda');
  });
});
