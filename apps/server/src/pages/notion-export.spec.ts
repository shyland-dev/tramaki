import { describe, expect, it } from 'vitest';
import { notionExport } from '../testing/notion-fixture.js';
import { makeZip } from '../testing/zip.js';
import { NotionImportError, parseCsv, parseNotionExport } from './notion-export.js';
import { ZipError } from './zip.js';

describe('export do Notion (ADR 0022)', () => {
  const parsed = parseNotionExport(notionExport());

  it('monta a árvore: pai antes dos filhos, títulos sem o id do Notion', () => {
    expect(parsed.pages.map((page) => [page.title, page.parent])).toEqual([
      ['Guia', null],
      ['Instalação', 0],
      ['Tarefas', 0],
      ['Comprar', 2],
    ]);
  });

  it('links internos viram [[notion:N]]; imagens e anexos viram aviso', () => {
    const guide = parsed.pages[0]!.markdown;
    expect(guide).toContain('Veja [[notion:1]] e [imagem: logo.png].');
    expect(guide).toContain('> 💡 Dica importante');
    expect(guide).toContain('[arquivo: manual.pdf]');
    expect(guide).toContain('[site](https://example.com)');
    expect(guide).toContain('[[notion:2]]');
    expect(guide).not.toMatch(/^# Guia/);
    expect([parsed.images, parsed.files]).toEqual([1, 1]);
  });

  it('banco de dados vira tabela (do _all.csv) com link para a página da linha', () => {
    expect(parsed.pages[2]!.markdown).toBe(
      [
        '| Name | Status | Tags |',
        '| --- | --- | --- |',
        '| [[notion:3]] | Feito | a, b |',
        '| Vender | Aberto |   |',
      ].join('\n'),
    );
    expect(parsed.pages[3]!.markdown).toBe('Status: Feito\n\nLevar a lista.');
  });

  it('CSV com aspas, vírgula e quebra de linha', () => {
    expect(parseCsv('a,"b, c","d ""e""\nf"\r\n1,2,3')).toEqual([
      ['a', 'b, c', 'd "e"\nf'],
      ['1', '2', '3'],
    ]);
  });

  it('recusa o que não é export do Notion', () => {
    expect(() => parseNotionExport(Buffer.from('nada'))).toThrow(ZipError);
    expect(() => parseNotionExport(makeZip({ 'foto.png': 'x' }))).toThrow(NotionImportError);
  });
});
