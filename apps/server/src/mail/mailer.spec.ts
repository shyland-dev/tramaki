import { describe, expect, it } from 'vitest';
import { maskEmail } from './mailer.js';

describe('maskEmail', () => {
  it('mostra só a primeira letra e o domínio', () => {
    expect(maskEmail('fulano@exemplo.com')).toBe('f***@exemplo.com');
  });

  it('não vaza nada de endereço inválido', () => {
    expect(maskEmail('sem-arroba')).toBe('***');
    expect(maskEmail('@exemplo.com')).toBe('***');
  });
});
