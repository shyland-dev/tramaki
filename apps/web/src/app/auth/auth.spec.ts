import { TestBed } from '@angular/core/testing';
import { convertToParamMap, provideRouter, Router, type UrlTree } from '@angular/router';
import { AUTH_CLIENT } from './auth-client';
import { authErrorMessage, genericError } from './auth-errors';
import { AuthService } from './auth.service';
import { authGuard, guestGuard, safeRedirect } from './guards';
import { fakeAuthClient } from './testing';

const ana = { id: 'u1', name: 'Ana', email: 'ana@example.com' };

function setup(fake = fakeAuthClient()) {
  TestBed.configureTestingModule({
    providers: [provideRouter([]), { provide: AUTH_CLIENT, useValue: fake.client }],
  });
  return { auth: TestBed.inject(AuthService), router: TestBed.inject(Router), calls: fake.calls };
}

const runGuard = (guard: typeof authGuard, url = '/', query: Record<string, string> = {}) =>
  TestBed.runInInjectionContext(() =>
    guard({ queryParamMap: convertToParamMap(query) } as never, { url } as never),
  ) as Promise<boolean | UrlTree>;

describe('authErrorMessage', () => {
  it('traduz códigos conhecidos e cai na mensagem genérica', () => {
    expect(authErrorMessage({ code: 'INVALID_EMAIL_OR_PASSWORD' })).toBe(
      'Email ou senha incorretos.',
    );
    expect(authErrorMessage({ status: 429 })).toContain('Muitas tentativas');
    expect(authErrorMessage({ code: 'ALGO_NOVO' })).toBe(genericError());
    expect(authErrorMessage(null)).toBe(genericError());
  });
});

describe('safeRedirect', () => {
  it('aceita só caminhos internos', () => {
    expect(safeRedirect('/pages/1')).toBe('/pages/1');
    expect(safeRedirect('//evil.example')).toBe('/');
    expect(safeRedirect('/\\evil.example')).toBe('/');
    expect(safeRedirect('https://evil.example')).toBe('/');
    expect(safeRedirect(undefined)).toBe('/');
  });
});

describe('guards', () => {
  it('authGuard manda para o login guardando a rota de origem', async () => {
    const { router } = setup();
    const result = await runGuard(authGuard, '/pages/1');
    expect(router.serializeUrl(result as UrlTree)).toBe('/login?redirect=%2Fpages%2F1');
  });

  it('authGuard deixa passar com sessão e guestGuard manda para o app', async () => {
    const { router } = setup(fakeAuthClient({ session: { user: ana } }));
    expect(await runGuard(authGuard)).toBe(true);
    expect(router.serializeUrl((await runGuard(guestGuard)) as UrlTree)).toBe('/');
  });

  it('guestGuard com sessão respeita o ?redirect= interno (volta do convite)', async () => {
    const { router } = setup(fakeAuthClient({ session: { user: ana } }));
    const back = await runGuard(guestGuard, '/signup', { redirect: '/invite/i1?accept=1' });
    expect(router.serializeUrl(back as UrlTree)).toBe('/invite/i1?accept=1');
    const evil = await runGuard(guestGuard, '/login', { redirect: '//evil.example' });
    expect(router.serializeUrl(evil as UrlTree)).toBe('/');
    // Fluxo OAuth (query assinada): o login abre mesmo com sessão.
    expect(await runGuard(guestGuard, '/login', { client_id: 'x', sig: 's' })).toBe(true);
  });

  it('sem rede ou com o server fora, authGuard vai para "Sem conexão" e não marca como deslogado', async () => {
    for (const sessionFailure of ['throw', { status: 0 }, { status: 502 }] as const) {
      TestBed.resetTestingModule();
      const { router, auth } = setup(fakeAuthClient({ sessionFailure }));
      const result = await runGuard(authGuard, '/w/docs');
      expect(router.serializeUrl(result as UrlTree)).toBe('/offline?redirect=%2Fw%2Fdocs');
      expect(auth.user()).toBeUndefined();
    }
  });

  it('401 do server continua sendo "sem sessão"', async () => {
    const { router } = setup(fakeAuthClient({ sessionFailure: { status: 401 } }));
    expect(router.serializeUrl((await runGuard(authGuard)) as UrlTree)).toBe('/login');
  });
});

describe('AuthService', () => {
  it('login com erro devolve a mensagem e não abre sessão', async () => {
    const { auth } = setup();
    expect(await auth.signIn('ana@example.com', 'errada')).toEqual({
      error: 'Email ou senha incorretos.',
    });
    expect(auth.user()).toBeUndefined();
  });

  it('login no fluxo OAuth devolve o próximo passo em vez de abrir a sessão', async () => {
    const { auth } = setup(
      fakeAuthClient({
        signIn: { data: { redirect: true, url: '/consent?client_id=x&sig=s' }, error: null },
      }),
    );
    expect(await auth.signIn(ana.email, 'senha-segura')).toEqual({
      continueTo: '/consent?client_id=x&sig=s',
    });
  });

  it('cadastro sem token pede confirmação de email', async () => {
    const { auth } = setup(
      fakeAuthClient({ signUp: { data: { token: null, user: ana }, error: null } }),
    );
    expect(await auth.signUp('Ana', ana.email, 'senha-segura')).toEqual({ verifyEmail: true });
    expect(auth.user()).toBeUndefined();
  });

  it('cadastro com token abre sessão e sair limpa', async () => {
    const { auth, calls } = setup(
      fakeAuthClient({ signUp: { data: { token: 't', user: ana }, error: null } }),
    );
    expect(await auth.signUp('Ana', ana.email, 'senha-segura')).toEqual({});
    expect(auth.user()).toEqual(ana);
    await auth.signOut();
    expect(auth.user()).toBeNull();
    expect(calls).toEqual(['signUp', 'signOut']);
  });
});
