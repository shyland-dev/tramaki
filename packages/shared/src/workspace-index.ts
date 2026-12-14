/**
 * Índice global do workspace (issue #40): o mapa de tudo, como uma árvore genealógica. Spaces →
 * páginas → subpáginas, com o resumo, os assuntos (títulos internos) e as ligações de cada página.
 * Serve à tela "Mapa" e aos agentes de IA (JSON e `index.md`; na Fase 2 vira resource MCP).
 */
import type { PageNode } from './wiki.ts';

export interface IndexPage extends PageNode {
  /** Caminho legível: "Guia / Instalação / Windows". */
  path: string;
  /** Primeiro parágrafo do Staging atual (rascunho ou última revisão). */
  summary: string;
  headings: { level: number; text: string }[];
  /** Páginas que esta cita (ids, só deste workspace e não excluídas). */
  linksTo: string[];
  /** Páginas que citam esta. */
  linkedFrom: string[];
  production: { revisionNumber: number; publishedAt: string } | null;
  /** Última mudança do Staging (rascunho salvo ou revisão), null se a página está vazia. */
  updatedAt: string | null;
}

export interface IndexSpace {
  id: string;
  name: string;
  slug: string;
  description: string | null;
  /** Lista plana em ordem de árvore; use `buildPageTree` para aninhar. */
  pages: IndexPage[];
}

export interface WorkspaceIndex {
  workspace: { id: string; name: string; slug: string };
  generatedAt: string;
  totals: { spaces: number; pages: number; links: number; published: number };
  spaces: IndexSpace[];
}

/**
 * Versão Markdown do índice, para colar num agente de IA ou baixar como `index.md`. Os links entre
 * páginas usam `[[Título]]`, como no conteúdo das páginas.
 */
export function indexToMarkdown(
  index: WorkspaceIndex,
  pageUrl: (pageId: string) => string,
  /** Referência do space no título (ex.: `space:<id>` para agentes, que precisam do id no create_page). */
  spaceRef?: (spaceId: string) => string,
): string {
  const titles = new Map(index.spaces.flatMap((space) => space.pages.map((p) => [p.id, p.title])));
  const wiki = (ids: string[]) => ids.map((id) => `[[${titles.get(id) ?? id}]]`).join(', ');
  const { totals } = index;
  const lines = [
    `# Índice do workspace ${index.workspace.name}`,
    '',
    `Gerado em ${index.generatedAt}. ${totals.spaces} spaces, ${totals.pages} páginas, ` +
      `${totals.links} ligações, ${totals.published} publicadas na Produção.`,
    '',
    'Cada página traz o resumo (primeiro parágrafo do Staging), os assuntos (títulos internos), ' +
      'as ligações e se está publicada. O Staging é o rascunho; a Produção é a versão oficial.',
  ];
  for (const space of index.spaces) {
    lines.push('', spaceRef ? `## ${space.name} (${spaceRef(space.id)})` : `## ${space.name}`);
    if (space.description) lines.push('', space.description);
    if (!space.pages.length) lines.push('', '_Sem páginas._');
    const depth = new Map<string, number>();
    for (const page of space.pages) {
      const level = page.parentId ? (depth.get(page.parentId) ?? 0) + 1 : 0;
      depth.set(page.id, level);
      const indent = '  '.repeat(level);
      const summary = page.summary ? ` — ${page.summary}` : ' — _(vazia)_';
      lines.push(`${indent}- [${page.title}](${pageUrl(page.id)})${summary}`);
      if (page.headings.length)
        lines.push(`${indent}  - Assuntos: ${page.headings.map((h) => h.text).join('; ')}`);
      if (page.linksTo.length) lines.push(`${indent}  - Cita: ${wiki(page.linksTo)}`);
      if (page.linkedFrom.length) lines.push(`${indent}  - Citada por: ${wiki(page.linkedFrom)}`);
      lines.push(
        `${indent}  - Produção: ${page.production ? `revisão #${page.production.revisionNumber}` : 'não publicada'}`,
      );
    }
  }
  return `${lines.join('\n')}\n`;
}
