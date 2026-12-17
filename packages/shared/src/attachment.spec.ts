import { describe, expect, it } from 'vitest';
import { formatBytes } from './attachment.ts';

describe('formatBytes', () => {
  it('escolhe a unidade e usa o separador do idioma', () => {
    expect(formatBytes(0, 'pt-BR')).toBe('0 B');
    expect(formatBytes(1536, 'pt-BR')).toBe('1,5 KB');
    expect(formatBytes(1536, 'en')).toBe('1.5 KB');
    expect(formatBytes(250 * 1024 ** 2, 'pt-BR')).toBe('250 MB');
  });
});
