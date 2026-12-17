import { describe, expect, it } from 'vitest';
import { loadEnv } from '../config.js';
import { authConfig } from './auth-config.js';

const base = {
  DATABASE_URL: 'postgres://u:p@localhost:5432/db',
  BETTER_AUTH_SECRET: 'a'.repeat(32),
  COLLAB_SECRET: 'b'.repeat(32),
};

describe('authConfig', () => {
  it('lista só providers com id e segredo, sem expor valores', () => {
    const env = loadEnv({
      ...base,
      GITHUB_CLIENT_ID: 'gh-id',
      GITHUB_CLIENT_SECRET: 'gh-secret',
      GOOGLE_CLIENT_ID: 'só-id',
    });
    const config = authConfig(env, true);
    expect(config).toEqual({
      socialProviders: ['github'],
      emailEnabled: true,
      ssoEnabled: true,
      semanticSearch: false,
      signup: 'open',
    });
    expect(authConfig(env, false, true).semanticSearch).toBe(true);
    expect(JSON.stringify(config)).not.toContain('gh-secret');
  });
});
