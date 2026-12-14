import { describe, expect, it } from 'vitest';
import { indexToMarkdown, type IndexPage, type WorkspaceIndex } from './workspace-index.ts';

const page = (over: Partial<IndexPage>): IndexPage => ({
  id: 'p',
  spaceId: 's',
  parentId: null,
  title: 'Página',
  slug: 'pagina',
  position: 0,
  path: 'Guia / Página',
  summary: '',
  headings: [],
  linksTo: [],
  linkedFrom: [],
  production: null,
  updatedAt: null,
  ...over,
});

describe('indexToMarkdown', () => {
  it('aninha subpáginas e escreve resumo, assuntos, ligações e publicação', () => {
    const index: WorkspaceIndex = {
      workspace: { id: 'w', name: 'Docs', slug: 'docs' },
      generatedAt: '2026-12-12T00:00:00.000Z',
      totals: { spaces: 2, pages: 2, links: 1, published: 1 },
      spaces: [
        {
          id: 's',
          name: 'Guia',
          slug: 'guia',
          description: 'Como usar',
          pages: [
            page({
              id: 'a',
              title: 'Instalação',
              summary: 'Baixe o app.',
              headings: [{ level: 2, text: 'Passos' }],
              linksTo: ['b'],
              production: { revisionNumber: 3, publishedAt: '2026-12-12T00:00:00.000Z' },
            }),
            page({ id: 'b', title: 'Windows', parentId: 'a', linkedFrom: ['a'] }),
          ],
        },
        { id: 't', name: 'Vazio', slug: 'vazio', description: null, pages: [] },
      ],
    };
    const md = indexToMarkdown(index, (id) => `/p/${id}`);
    expect(md).toContain('# Índice do workspace Docs');
    expect(md).toContain('2 spaces, 2 páginas, 1 ligações, 1 publicadas');
    expect(md).toContain('## Guia\n\nComo usar');
    expect(md).toContain(
      '- [Instalação](/p/a) — Baixe o app.\n  - Assuntos: Passos\n  - Cita: [[Windows]]\n  - Produção: revisão #3',
    );
    expect(md).toContain(
      '  - [Windows](/p/b) — _(vazia)_\n    - Citada por: [[Instalação]]\n    - Produção: não publicada',
    );
    expect(md).toContain('## Vazio\n\n_Sem páginas._');
    // Para agentes, o título do space traz o id (o create_page precisa dele).
    const forAgents = indexToMarkdown(
      index,
      (id) => `page:${id}`,
      (id) => `space:${id}`,
    );
    expect(forAgents).toContain('## Guia (space:s)\n\nComo usar');
    expect(forAgents).toContain('## Vazio (space:t)');
  });
});
