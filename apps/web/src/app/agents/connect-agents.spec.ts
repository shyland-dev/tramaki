import { TestBed } from '@angular/core/testing';
import { DialogService, SnackbarService } from '@shyland-dev/ui';
import type { ConnectedApps } from '@tramaki/shared';
import { saveLocale } from '../i18n/locale';
import { ConnectAgents } from './connect-agents';

const DATA: ConnectedApps = {
  mcpUrl: 'https://app.example.com/mcp',
  apps: [
    {
      clientId: 'https://claude.ai/oauth/claude-code-client-metadata',
      name: 'Claude Code',
      uri: null,
      scopes: ['openid', 'wiki:read', 'wiki:draft'],
      connectedAt: '2026-12-13T12:00:00.000Z',
    },
  ],
};

describe('ConnectAgents', () => {
  let calls: { url: string; method: string }[];
  let data: ConnectedApps;
  const confirm = vi.fn();

  beforeEach(() => {
    calls = [];
    data = structuredClone(DATA);
    confirm.mockReset();
    vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
      const method = init?.method ?? 'GET';
      calls.push({ url, method });
      if (method === 'DELETE') {
        data.apps = [];
        return new Response(null, { status: 204 });
      }
      return new Response(JSON.stringify(data));
    });
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    localStorage.removeItem('tramaki.locale');
  });

  async function render() {
    TestBed.configureTestingModule({
      imports: [ConnectAgents],
      providers: [
        { provide: DialogService, useValue: { confirm } },
        { provide: SnackbarService, useValue: { show: vi.fn() } },
      ],
    });
    const fixture = TestBed.createComponent(ConnectAgents);
    await fixture.whenStable();
    await new Promise((resolve) => setTimeout(resolve));
    await fixture.whenStable();
    return { fixture, el: fixture.nativeElement as HTMLElement };
  }

  const click = async (
    fixture: Awaited<ReturnType<typeof render>>['fixture'],
    button: Element | undefined,
  ) => {
    (button as HTMLButtonElement).click();
    await new Promise((resolve) => setTimeout(resolve));
    await fixture.whenStable();
  };

  it('mostra a URL do MCP e o comando do Claude Code', async () => {
    const { el } = await render();
    expect(el.querySelector('.url-text')?.textContent).toBe('https://app.example.com/mcp');
    expect(el.querySelector('.snippet code')?.textContent).toBe(
      'claude mcp add --transport http tramaki https://app.example.com/mcp',
    );
  });

  it('troca o passo a passo pelo app escolhido', async () => {
    const { fixture, el } = await render();
    const cursor = Array.from(el.querySelectorAll('shy-segmented-item')).find((item) =>
      item.textContent?.includes('Cursor'),
    );
    await click(fixture, cursor?.querySelector('input') ?? undefined);
    expect(JSON.parse(el.querySelector('.snippet code')!.textContent!)).toEqual({
      mcpServers: { tramaki: { url: 'https://app.example.com/mcp' } },
    });
  });

  it('lista o app só com os scopes do Tramaki e desconecta depois de confirmar', async () => {
    const { fixture, el } = await render();
    expect(el.querySelector('.app .name')?.textContent).toBe('Claude Code');
    expect(
      Array.from(el.querySelectorAll('.app shy-badge')).map((badge) => badge.textContent?.trim()),
    ).toEqual(['Ler', 'Escrever rascunhos']);

    const button = el.querySelector('.app button') ?? undefined;
    confirm.mockResolvedValueOnce(false);
    await click(fixture, button);
    expect(calls.some((call) => call.method === 'DELETE')).toBe(false);

    confirm.mockResolvedValueOnce(true);
    await click(fixture, button);
    expect(calls).toContainEqual({
      url: `/api/me/agents?clientId=${encodeURIComponent(DATA.apps[0]!.clientId)}`,
      method: 'DELETE',
    });
    expect(el.querySelector('.app')).toBeNull();
  });

  it('avisa quando o MCP está desligado', async () => {
    data.mcpUrl = null;
    const { el } = await render();
    expect(el.querySelector('shy-alert')?.textContent).toContain('MCP desligado');
    expect(el.querySelector('.snippet')).toBeNull();
  });

  it('em inglês: passos, scopes e datas no idioma escolhido', async () => {
    saveLocale('en');
    const { el } = await render();
    expect(el.querySelector('.steps li')?.textContent).toBe(
      'Run the command below in the terminal.',
    );
    expect(el.querySelector('.scopes')?.textContent).toContain('Write drafts');
    expect(el.textContent).toContain('Connected on 12/13/26');
  });
});
