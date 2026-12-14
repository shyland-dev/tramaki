import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { AUTH_CLIENT } from './auth-client';
import { Consent } from './consent';
import { pageNavigation } from './leave';
import { fakeAuthClient } from './testing';

// Query como o server manda: params do authorize mais a assinatura.
const QUERY = new URLSearchParams({
  client_id: 'https://claude.ai/oauth/client.json',
  scope: 'wiki:read wiki:draft offline_access',
  exp: '1800000000',
  sig: 'assinatura',
}).toString();

describe('Consent', () => {
  let requests: { url: string; body?: unknown }[];

  beforeEach(() => {
    requests = [];
    vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
      requests.push({ url, body: init?.body ? JSON.parse(String(init.body)) : undefined });
      if (url.startsWith('/api/auth/oauth2/public-client')) {
        return new Response(
          JSON.stringify({ client_name: 'Claude Code', client_uri: 'https://claude.ai' }),
        );
      }
      return new Response(JSON.stringify({ url: 'http://127.0.0.1:33418/callback?code=x' }));
    });
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  async function render() {
    TestBed.configureTestingModule({
      imports: [Consent],
      providers: [provideRouter([]), { provide: AUTH_CLIENT, useValue: fakeAuthClient().client }],
    });
    history.replaceState(null, '', `/consent?${QUERY}`);
    const fixture = TestBed.createComponent(Consent);
    await fixture.whenStable();
    await new Promise((resolve) => setTimeout(resolve));
    await fixture.whenStable();
    return { fixture, el: fixture.nativeElement as HTMLElement };
  }

  it('mostra o agente e o que cada scope permite', async () => {
    const { el } = await render();
    expect(requests[0]?.url).toBe(
      '/api/auth/oauth2/public-client?client_id=https%3A%2F%2Fclaude.ai%2Foauth%2Fclient.json',
    );
    expect(el.querySelector('.lead')?.textContent).toContain('Claude Code');
    expect(el.querySelector('.lead')?.textContent).toContain('claude.ai');
    const scopes = Array.from(el.querySelectorAll('.scopes li')).map((li) => li.textContent);
    expect(scopes).toHaveLength(3);
    expect(scopes[1]).toContain('Criar e editar rascunhos no Staging');
  });

  it('aprovar envia a query assinada e volta para o agente', async () => {
    const assign = vi.spyOn(pageNavigation, 'assign').mockImplementation(() => undefined);
    const { fixture, el } = await render();
    el.querySelector<HTMLButtonElement>('.actions button')!.click();
    await fixture.whenStable();
    await new Promise((resolve) => setTimeout(resolve));

    const consent = requests.find((request) => request.url === '/api/auth/oauth2/consent');
    expect(consent?.body).toEqual({ accept: true, oauth_query: QUERY });
    expect(assign).toHaveBeenCalledWith('http://127.0.0.1:33418/callback?code=x');
  });
});
