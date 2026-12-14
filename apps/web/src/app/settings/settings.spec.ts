import { TestBed } from '@angular/core/testing';
import { AUTH_CLIENT } from '../auth/auth-client';
import { AuthService } from '../auth/auth.service';
import { fakeAuthClient } from '../auth/testing';
import { applyFontScale, setFontScale, storedFontScale } from './font-scale';

describe('tamanho da fonte (#160)', () => {
  afterEach(() => {
    setFontScale('md');
  });

  it('guarda a escolha no aparelho e aplica no <html>', () => {
    setFontScale('lg');
    expect(storedFontScale()).toBe('lg');
    expect(document.documentElement.style.fontSize).toBe('112.5%');
    setFontScale('md');
    expect(storedFontScale()).toBe('md');
    expect(document.documentElement.style.fontSize).toBe('');
  });

  it('valor desconhecido no localStorage volta ao padrão', () => {
    localStorage.setItem('tramaki.font-scale', 'gigante');
    expect(storedFontScale()).toBe('md');
    applyFontScale(storedFontScale());
    expect(document.documentElement.style.fontSize).toBe('');
  });
});

describe('senha em Configurações (#160)', () => {
  function setup(fake = fakeAuthClient()) {
    TestBed.configureTestingModule({
      providers: [{ provide: AUTH_CLIENT, useValue: fake.client }],
    });
    return { auth: TestBed.inject(AuthService), calls: fake.calls };
  }

  it('só quem tem conta com senha (credential) vê a troca', async () => {
    expect(
      await setup(fakeAuthClient({ accounts: [{ providerId: 'github' }] })).auth.hasPassword(),
    ).toBe(false);
    TestBed.resetTestingModule();
    expect(
      await setup(fakeAuthClient({ accounts: [{ providerId: 'credential' }] })).auth.hasPassword(),
    ).toBe(true);
  });

  it('troca a senha encerrando as outras sessões e traduz senha atual errada', async () => {
    const ok = setup();
    expect(await ok.auth.changePassword('velha-123', 'nova-senha-123')).toEqual({});
    expect(ok.calls[0]).toContain('"revokeOtherSessions":true');
    TestBed.resetTestingModule();
    const wrong = setup(
      fakeAuthClient({
        changePassword: { data: null, error: { code: 'INVALID_PASSWORD', status: 400 } },
      }),
    );
    expect(await wrong.auth.changePassword('errada', 'nova-senha-123')).toEqual({
      error: 'A senha atual não confere.',
    });
  });
});
