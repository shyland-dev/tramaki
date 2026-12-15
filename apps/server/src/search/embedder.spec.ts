import { describe, expect, it } from 'vitest';
import { createEmbedder } from './embedder.js';

describe('createEmbedder', () => {
  it('desligada não carrega nada; sem o modelo avisa e desliga', () => {
    expect(createEmbedder({ SEMANTIC_SEARCH: false, SEMANTIC_MODEL_DIR: 'x' })).toBeNull();
    const warnings: string[] = [];
    const embedder = createEmbedder(
      { SEMANTIC_SEARCH: true, SEMANTIC_MODEL_DIR: '/nao/existe' },
      (message) => warnings.push(message),
    );
    expect(embedder).toBeNull();
    expect(warnings[0]).toContain('/nao/existe');
  });
});
