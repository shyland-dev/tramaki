import { SOCIAL_PROVIDERS, type AuthConfig } from '@tramaki/shared';
import type { Env } from '../config.js';

export const AUTH_CONFIG = Symbol('AUTH_CONFIG');

// Só nomes de providers e flags: nada de ids ou segredos.
export function authConfig(env: Env, emailEnabled: boolean, semanticSearch = false): AuthConfig {
  const configured = {
    github: env.GITHUB_CLIENT_ID && env.GITHUB_CLIENT_SECRET,
    google: env.GOOGLE_CLIENT_ID && env.GOOGLE_CLIENT_SECRET,
    microsoft: env.MICROSOFT_CLIENT_ID && env.MICROSOFT_CLIENT_SECRET,
  };
  return {
    socialProviders: SOCIAL_PROVIDERS.filter((provider) => Boolean(configured[provider])),
    emailEnabled,
    ssoEnabled: env.SSO_ENABLED,
    semanticSearch,
    signup: 'open',
  };
}
