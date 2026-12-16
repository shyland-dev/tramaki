import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { AUTH_CLIENT } from './auth-client';
import { Login } from './login';
import { fakeAuthClient } from './testing';

describe('Login', () => {
  beforeEach(() => {
    vi.stubGlobal(
      'fetch',
      async () =>
        new Response(JSON.stringify({ socialProviders: ['github'], emailEnabled: false })),
    );
  });
  afterEach(() => vi.unstubAllGlobals());

  function render(fake = fakeAuthClient()) {
    TestBed.configureTestingModule({
      imports: [Login],
      providers: [provideRouter([]), { provide: AUTH_CLIENT, useValue: fake.client }],
    });
    const fixture = TestBed.createComponent(Login);
    return { fixture, el: fixture.nativeElement as HTMLElement, calls: fake.calls };
  }

  it('não envia o formulário vazio', async () => {
    const { fixture, el, calls } = render();
    await fixture.whenStable();
    el.querySelector<HTMLButtonElement>('button[type=submit]')!.click();
    await fixture.whenStable();
    expect(calls).toEqual([]);
  });

  it('mostra o erro do server e o botão do provider ativo', async () => {
    const { fixture, el } = render();
    await fixture.whenStable();
    expect(el.textContent).toContain('Continuar com GitHub');

    const [email, password] = Array.from(el.querySelectorAll<HTMLInputElement>('form input'));
    email!.value = 'ana@example.com';
    email!.dispatchEvent(new Event('input'));
    password!.value = 'errada-123';
    password!.dispatchEvent(new Event('input'));
    el.querySelector<HTMLButtonElement>('button[type=submit]')!.click();
    await fixture.whenStable();

    expect(el.querySelector('shy-alert')?.textContent).toContain('Email ou senha incorretos.');
  });
});
