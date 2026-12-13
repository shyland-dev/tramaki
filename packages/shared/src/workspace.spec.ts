import { describe, expect, it } from 'vitest';
import { slugify, workspaceSlugSchema } from './workspace.ts';

describe('slug do workspace', () => {
  it('gera slug sem acentos e válido', () => {
    expect(slugify('  Documentação Técnica / Time A ')).toBe('documentacao-tecnica-time-a');
    expect(workspaceSlugSchema.safeParse(slugify('Engenharia & Produto')).success).toBe(true);
  });

  it('recusa slug com maiúsculas, espaços ou hífen nas pontas', () => {
    for (const slug of ['Docs', 'meu time', '-docs', 'docs-', 'a']) {
      expect(workspaceSlugSchema.safeParse(slug).success).toBe(false);
    }
  });
});
