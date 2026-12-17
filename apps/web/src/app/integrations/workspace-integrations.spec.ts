import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { DialogService, SnackbarService } from '@shyland-dev/ui';
import type { IntegrationStatus } from '@tramaki/shared';
import { CurrentWorkspace } from '../workspaces/current-workspace';
import { WorkspaceIntegrations } from './workspace-integrations';

describe('WorkspaceIntegrations', () => {
  let github: IntegrationStatus;
  const confirm = vi.fn();

  beforeEach(() => {
    confirm.mockReset();
    vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
      if (url.endsWith('/integrations') && (init?.method ?? 'GET') === 'GET') {
        return new Response(JSON.stringify([github]));
      }
      if (url.endsWith('/git')) {
        return new Response(JSON.stringify({ providers: [], targets: [] }));
      }
      if (init?.method === 'DELETE') {
        github = { ...github, connection: null };
        return new Response(null, { status: 204 });
      }
      // Agentes de IA, embaixo da mesma aba.
      return new Response(JSON.stringify({ mcpUrl: null, apps: [] }));
    });
  });
  afterEach(() => vi.unstubAllGlobals());

  async function render(manage: boolean) {
    TestBed.configureTestingModule({
      imports: [WorkspaceIntegrations],
      providers: [
        provideRouter([]),
        { provide: DialogService, useValue: { confirm } },
        { provide: SnackbarService, useValue: { show: vi.fn() } },
        {
          provide: CurrentWorkspace,
          useValue: {
            id: signal('ws1'),
            detail: signal({ id: 'ws1', slug: 'docs', name: 'Docs' }),
            can: () => manage,
            changes: { workspace: signal(0) },
          },
        },
      ],
    });
    const fixture = TestBed.createComponent(WorkspaceIntegrations);
    await fixture.whenStable();
    await new Promise((resolve) => setTimeout(resolve));
    await fixture.whenStable();
    return { fixture, el: fixture.nativeElement as HTMLElement };
  }

  const buttons = (el: HTMLElement) =>
    [...el.querySelectorAll('.provider button')].map((b) => b.textContent?.trim());

  it('admin vê "Conectar GitHub" quando o servidor tem o app', async () => {
    github = { provider: 'github', available: true, connection: null };
    const { el } = await render(true);
    expect(buttons(el)).toEqual(['Conectar GitHub']);
  });

  it('quem não administra vê o estado, sem ações', async () => {
    github = {
      provider: 'github',
      available: true,
      connection: { account: 'acme', connectedAt: '2026-12-14T12:00:00Z', connectedBy: 'Ana' },
    };
    const { el } = await render(false);
    expect(el.querySelector('.provider')?.textContent).toContain('acme');
    expect(el.querySelector('.provider')?.textContent).toContain('Conectado');
    expect(buttons(el)).toEqual([]);
  });

  it('desconecta depois de confirmar', async () => {
    github = {
      provider: 'github',
      available: true,
      connection: { account: 'acme', connectedAt: '2026-12-14T12:00:00Z', connectedBy: 'Ana' },
    };
    confirm.mockResolvedValue(true);
    const { fixture, el } = await render(true);
    (el.querySelector('.provider button') as HTMLButtonElement).click();
    await new Promise((resolve) => setTimeout(resolve));
    await fixture.whenStable();
    expect(confirm).toHaveBeenCalled();
    expect(buttons(el)).toEqual(['Conectar GitHub']);
  });

  it('sem o app configurado, explica onde configurar', async () => {
    github = { provider: 'github', available: false, connection: null };
    const { el } = await render(true);
    expect(el.textContent).toContain('docs/self-host.md');
    expect(buttons(el)).toEqual([]);
  });
});
