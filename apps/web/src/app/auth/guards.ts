import { inject } from '@angular/core';
import { type CanActivateFn, Router } from '@angular/router';
import { AuthService } from './auth.service';

// inject() só vale antes do primeiro await (contexto de injeção).

// Rotas do app: sem sessão, vai para o login e volta para onde estava depois.
// Sem rede, vai para a tela "Sem conexão", que volta para a rota quando a rede voltar.
export const authGuard: CanActivateFn = async (_route, state) => {
  const auth = inject(AuthService);
  const router = inject(Router);
  const session = await auth.ensureSession();
  if (session && session !== 'offline') return true;
  return router.createUrlTree([session === 'offline' ? '/offline' : '/login'], {
    queryParams: state.url && state.url !== '/' ? { redirect: state.url } : {},
  });
};

// Login e cadastro: quem já está logado vai direto para o app (ou para o `?redirect=`).
export const guestGuard: CanActivateFn = async (route) => {
  const auth = inject(AuthService);
  const router = inject(Router);
  const session = await auth.ensureSession();
  if (!session || session === 'offline') return true;
  return router.parseUrl(safeRedirect(route.queryParamMap.get('redirect')));
};

/** Só aceita caminhos internos, para o redirect não virar open redirect. */
export function safeRedirect(value: string | null | undefined): string {
  return value && value.startsWith('/') && !value.startsWith('//') && !value.startsWith('/\\')
    ? value
    : '/';
}
