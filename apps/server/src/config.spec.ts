import { describe, expect, it } from 'vitest';
import { loadEnv } from './config.js';

const base = {
  DATABASE_URL: 'postgres://tramaki:tramaki@127.0.0.1:5433/tramaki',
  BETTER_AUTH_SECRET: 'a'.repeat(32),
  COLLAB_SECRET: 'b'.repeat(32),
};

describe('loadEnv', () => {
  it('aplica os padrões e trata variável vazia como não definida', () => {
    const env = loadEnv({ ...base, GITHUB_CLIENT_ID: '', SMTP_HOST: '  ' });
    expect(env.SERVER_PORT).toBe(3000);
    expect(env.PUBLIC_URL).toBe('http://localhost:4200');
    expect(env.GITHUB_CLIENT_ID).toBeUndefined();
    expect(env.SMTP_HOST).toBeUndefined();
    expect(env.SMTP_SECURE).toBe(false);
  });

  it('recusa segredo curto sem vazar o valor na mensagem', () => {
    const secret = 'curto-demais';
    expect(() => loadEnv({ ...base, BETTER_AUTH_SECRET: secret })).toThrow(/BETTER_AUTH_SECRET/);
    try {
      loadEnv({ ...base, BETTER_AUTH_SECRET: secret });
    } catch (error) {
      expect(String(error)).not.toContain(secret);
    }
  });

  it('busca semântica ligada por padrão, com a pasta do modelo configurável', () => {
    expect(loadEnv(base)).toMatchObject({
      SEMANTIC_SEARCH: true,
      SEMANTIC_MODEL_DIR: 'models/paraphrase-multilingual-minilm',
    });
    expect(loadEnv({ ...base, SEMANTIC_SEARCH: 'false' }).SEMANTIC_SEARCH).toBe(false);
  });

  it('lê TRUSTED_PROXIES como lista', () => {
    expect(loadEnv(base).TRUSTED_PROXIES).toEqual([]);
    expect(
      loadEnv({ ...base, TRUSTED_PROXIES: ' 127.0.0.1, 172.30.104.0/24 ,' }).TRUSTED_PROXIES,
    ).toEqual(['127.0.0.1', '172.30.104.0/24']);
  });

  it('exige DATABASE_URL', () => {
    expect(() => loadEnv({ BETTER_AUTH_SECRET: base.BETTER_AUTH_SECRET })).toThrow(/DATABASE_URL/);
  });
});
