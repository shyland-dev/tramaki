import { Injectable, inject, signal } from '@angular/core';
import type { AuthConfig, SocialProvider } from '@tramaki/shared';
import { currentMessages } from '../i18n/i18n';
import { OfflineStore } from '../offline/offline-store';
import { AUTH_CLIENT } from './auth-client';
import { authErrorMessage } from './auth-errors';

export interface CurrentUser {
  id: string;
  name: string;
  email: string;
  image?: string | null;
}

/** Tamanho mínimo da senha (o mesmo do Better Auth no server). */
export const MIN_PASSWORD = 8;

/** Resultado de uma ação de auth: sem `error`, deu certo. */
export interface AuthResult {
  error?: string;
}

/** No fluxo OAuth de um agente MCP, o login devolve para onde seguir (consentimento ou o app). */
export interface SignInResult extends AuthResult {
  continueTo?: string;
}

@Injectable({ providedIn: 'root' })
export class AuthService {
  private readonly client = inject(AUTH_CLIENT);
  private readonly store = inject(OfflineStore);
  private configRequest?: Promise<AuthConfig>;

  /** `undefined` enquanto a sessão não foi carregada; `null` sem sessão. */
  readonly user = signal<CurrentUser | null | undefined>(undefined);
  /** Sem rede, usando a última sessão confirmada para ler o Publicado salvo (ADR 0021). */
  readonly offline = signal(false);

  /**
   * Carrega a sessão uma vez (os guards chamam antes de cada navegação). Sem resposta do server
   * (sem rede ou server fora), devolve `'offline'` e não grava nada: isso não é "deslogado", e a
   * próxima navegação tenta de novo.
   */
  async ensureSession(): Promise<CurrentUser | null | 'offline'> {
    const current = this.user();
    if (current !== undefined) return current;
    try {
      const { data, error } = await this.client.getSession();
      if (error && unreachable(error.status)) return 'offline';
      this.setConfirmed(data?.user ?? null);
    } catch {
      return 'offline';
    }
    return this.user() ?? null;
  }

  /**
   * Sem rede: retoma a última sessão confirmada pelo servidor, se tiver menos de 30 dias, para ler
   * o Publicado salvo. Quando a rede volta, confere a sessão de novo.
   */
  async resumeOffline(): Promise<CurrentUser | null> {
    const user = await this.store.savedUser();
    if (!user) return null;
    this.user.set(user);
    if (!this.offline()) {
      this.offline.set(true);
      const online = () => {
        this.offline.set(false);
        this.user.set(undefined);
        void this.ensureSession();
      };
      window.addEventListener('online', online, { once: true });
    }
    return user;
  }

  /** Sessão confirmada pelo servidor: guarda a pessoa para o modo offline, ou apaga o salvo. */
  private setConfirmed(user: CurrentUser | null): void {
    this.user.set(user);
    void (user ? this.store.rememberUser(user) : this.store.clear());
  }

  /** Config pública do server (providers sociais, email). Em erro, assume o mínimo. */
  config(): Promise<AuthConfig> {
    this.configRequest ??= fetch('/api/auth-config')
      .then((response) =>
        response.ok ? (response.json() as Promise<AuthConfig>) : Promise.reject(),
      )
      .catch(() => ({
        socialProviders: [],
        emailEnabled: false,
        ssoEnabled: false,
        semanticSearch: false,
        signup: 'open' as const,
      }));
    return this.configRequest;
  }

  async signIn(email: string, password: string): Promise<SignInResult> {
    const { data, error } = await this.client.signIn.email({ email, password });
    if (error) return { error: authErrorMessage(error) };
    // Com a query assinada do OAuth, o server responde com o próximo passo em vez do usuário.
    const next = data as unknown as { redirect?: boolean; url?: string };
    if (next.redirect && next.url) return { continueTo: next.url };
    this.setConfirmed(data.user);
    return {};
  }

  /** Com email ativo, o cadastro não abre sessão: a pessoa precisa confirmar o email. */
  async signUp(
    name: string,
    email: string,
    password: string,
    callbackURL = '/',
  ): Promise<AuthResult & { verifyEmail?: boolean }> {
    // callbackURL: para onde o link de confirmação do email leva, já logado.
    const { data, error } = await this.client.signUp.email({
      name,
      email,
      password,
      callbackURL,
    });
    if (error) return { error: authErrorMessage(error) };
    if (!data.token) return { verifyEmail: true };
    this.setConfirmed(data.user);
    return {};
  }

  /** Redireciona para o provider; volta para `callbackURL` já logado. */
  async signInSocial(provider: SocialProvider, callbackURL = '/'): Promise<AuthResult> {
    const { error } = await this.client.signIn.social({
      provider,
      callbackURL,
      errorCallbackURL: '/login',
    });
    return error ? { error: authErrorMessage(error) } : {};
  }

  /**
   * Login por SSO do workspace (ADR 0026): o server acha o provedor pelo domínio do email e devolve a
   * URL dele. Sem provedor (ou com o domínio ainda não verificado), o server responde 404.
   */
  async signInSso(email: string, callbackURL = '/'): Promise<AuthResult & { url?: string }> {
    const { data, error } = await this.client.$fetch<{ url: string }>('/sign-in/sso', {
      method: 'POST',
      body: {
        email,
        callbackURL: new URL(callbackURL, location.origin).href,
        errorCallbackURL: new URL('/login', location.origin).href,
      },
    });
    if (error) {
      const t = currentMessages().login;
      if (error.status === 404) return { error: t.ssoNoProvider };
      // 401: o provedor existe, mas o domínio ainda não foi verificado por DNS.
      if (error.status === 401) return { error: t.ssoNotVerified };
      return { error: authErrorMessage(error) };
    }
    return { url: data.url };
  }

  /** A conta tem senha própria? Quem só entra com GitHub, Google ou Microsoft não tem. */
  async hasPassword(): Promise<boolean> {
    const { data } = await this.client.listAccounts();
    return (data ?? []).some((account) => account.providerId === 'credential');
  }

  /** Troca a senha e encerra as outras sessões (outros aparelhos precisam entrar de novo). */
  async changePassword(currentPassword: string, newPassword: string): Promise<AuthResult> {
    const { error } = await this.client.changePassword({
      currentPassword,
      newPassword,
      revokeOtherSessions: true,
    });
    return error ? { error: authErrorMessage(error) } : {};
  }

  async signOut(): Promise<void> {
    await this.client.signOut();
    this.setConfirmed(null);
  }
}

/** Sem status HTTP (falha de rede) ou erro do próprio server: a sessão não pôde ser conferida. */
function unreachable(status: number | undefined): boolean {
  return !status || status >= 500;
}
