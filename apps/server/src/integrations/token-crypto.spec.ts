import { describe, expect, it } from 'vitest';
import { openToken, sealToken, tokenKey } from './token-crypto.js';

describe('token-crypto', () => {
  const key = tokenKey('segredo-do-server-com-tamanho-bom');

  it('cifra e decifra, com IV novo a cada vez', () => {
    const a = sealToken(key, 'refresh-token');
    expect(a).not.toContain('refresh-token');
    expect(a).not.toBe(sealToken(key, 'refresh-token'));
    expect(openToken(key, a)).toBe('refresh-token');
  });

  it('valor adulterado ou de outra chave vira null', () => {
    const sealed = sealToken(key, 'refresh-token');
    const [iv, tag, data] = sealed.split('.');
    expect(openToken(key, `${iv}.${tag}.${data!.slice(0, -2)}AA`)).toBeNull();
    expect(openToken(tokenKey('outro-segredo-qualquer-aqui'), sealed)).toBeNull();
    expect(openToken(key, 'lixo')).toBeNull();
  });
});
