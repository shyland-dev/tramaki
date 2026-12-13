import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { ActivityFeed } from './activity-feed';

const event = (id: string, action: string, createdAt: string, data = {}) => ({
  id,
  actor: { type: 'user', id: 'u1', name: 'Ana' },
  action,
  target: { type: 'page', id: 'p1', label: 'Guia' },
  pageId: 'p1',
  data,
  createdAt,
});

describe('ActivityFeed', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('agrupa por dia, descreve em pt-BR e mostra as linhas das revisões', async () => {
    const now = new Date().toISOString();
    vi.stubGlobal(
      'fetch',
      vi.fn(
        async () =>
          new Response(
            JSON.stringify([
              event('e2', 'revision.created', now, { number: 2, added: 3, removed: 1 }),
              event('e1', 'page.created', '2026-01-05T12:00:00.000Z'),
            ]),
            { status: 200 },
          ),
      ),
    );
    TestBed.configureTestingModule({ providers: [provideRouter([])] });
    const fixture = TestBed.createComponent(ActivityFeed);
    fixture.componentRef.setInput('workspaceId', 'w1');
    fixture.componentRef.setInput('workspaceSlug', 'docs');
    await fixture.whenStable();
    await new Promise((resolve) => setTimeout(resolve));
    await fixture.whenStable();

    const host = fixture.nativeElement as HTMLElement;
    const days = [...host.querySelectorAll('.day-title')].map((el) => el.textContent?.trim());
    expect(days).toEqual(['Hoje', '5 de janeiro de 2026']);
    expect(host.querySelector('.line')?.textContent).toContain('salvou a revisão #2 de Guia');
    expect(host.querySelector('.added')?.textContent).toContain('+3');
    expect(vi.mocked(fetch).mock.calls[0]![0]).toBe(
      '/api/workspaces/w1/activity?category=all&limit=30',
    );
  });
});
