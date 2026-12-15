import { makeZip } from './zip.js';

// Ids no formato do Notion (32 hex) para os nomes de arquivo do export.
export const NOTION_IDS = {
  guide: 'a'.repeat(32),
  install: 'b'.repeat(32),
  tasks: 'c'.repeat(32),
  buy: 'd'.repeat(32),
};

/** Export "Markdown & CSV" do Notion, como vem em partes: um zip dentro do outro. */
export function notionExport(): Buffer {
  const { guide, install, tasks, buy } = NOTION_IDS;
  const dir = `Export/Guia ${guide}`;
  const enc = (path: string) => encodeURIComponent(path);
  const part = makeZip({
    [`${dir}.md`]: [
      '# Guia',
      '',
      `Veja [Instalação](${enc(`Guia ${guide}`)}/${enc(`Instalação ${install}`)}.md) e ![logo](${enc(`Guia ${guide}`)}/logo.png).`,
      '',
      '<aside>',
      '💡 Dica importante',
      '</aside>',
      '',
      `Manual: [manual.pdf](${enc(`Guia ${guide}`)}/manual.pdf), [site](https://example.com) e [tarefas](https://www.notion.so/Tarefas-${tasks}).`,
    ].join('\n'),
    [`${dir}/Instalação ${install}.md`]: '# Instalação\n\nRode o compose.',
    [`${dir}/Tarefas ${tasks}.csv`]: 'Name,Status\nComprar,Feito\n',
    [`${dir}/Tarefas ${tasks}_all.csv`]:
      '\uFEFFName,Status,Tags\nComprar,Feito,"a, b"\nVender,Aberto,\n',
    [`${dir}/Tarefas ${tasks}/Comprar ${buy}.md`]: '# Comprar\n\nStatus: Feito\n\nLevar a lista.',
    [`${dir}/logo.png`]: Buffer.from([0x89, 0x50, 0x4e, 0x47]),
  });
  return makeZip({ 'Export-Part-1.zip': part });
}
