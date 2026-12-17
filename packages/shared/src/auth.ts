// O que o web precisa saber da configuração de auth do server (GET /api/auth-config).
export const SOCIAL_PROVIDERS = ['github', 'google', 'microsoft'] as const;
export type SocialProvider = (typeof SOCIAL_PROVIDERS)[number];

export interface AuthConfig {
  /** Providers sociais ativos (id e segredo definidos no ambiente). */
  socialProviders: SocialProvider[];
  /** true quando há SMTP: cadastro exige confirmar o email e existe reset de senha. */
  emailEnabled: boolean;
  /** true quando o login por SSO (OIDC/SAML por workspace, ADR 0026) está ligado. */
  ssoEnabled: boolean;
  /** Busca semântica ligada e com o modelo instalado (ADR 0027). */
  semanticSearch: boolean;
  /** Cadastro aberto ou só para quem foi convidado (ADR 0030). */
  signup: 'open' | 'invite';
}
