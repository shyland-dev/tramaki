import { z } from 'zod';
import { slugify, workspaceSlugSchema } from './workspace.ts';

// Slug de space e de página: mesmas regras do slug do workspace (vai na URL).
export const wikiSlugSchema = workspaceSlugSchema;

const titleSchema = z
  .string()
  .trim()
  .min(1, 'Informe o título.')
  .max(160, 'Use no máximo 160 caracteres.');

export const spaceCreateSchema = z.object({
  name: z.string().trim().min(1, 'Informe o nome.').max(80, 'Use no máximo 80 caracteres.'),
  slug: wikiSlugSchema.optional(),
  description: z.string().trim().max(280, 'Use no máximo 280 caracteres.').optional(),
});
export type SpaceCreate = z.infer<typeof spaceCreateSchema>;

export const spaceUpdateSchema = spaceCreateSchema.partial();
export type SpaceUpdate = z.infer<typeof spaceUpdateSchema>;

export const pageCreateSchema = z.object({
  title: titleSchema,
  slug: wikiSlugSchema.optional(),
  parentId: z.string().min(1).nullable().optional(),
  /** Modelo do app ou do workspace que preenche o rascunho (ADR 0038). */
  templateId: z.string().min(1).max(64).optional(),
});
export type PageCreate = z.infer<typeof pageCreateSchema>;

export const pageUpdateSchema = z.object({
  title: titleSchema.optional(),
  slug: wikiSlugSchema.optional(),
  parentId: z.string().min(1).nullable().optional(),
  position: z.number().int().min(0).optional(),
});
export type PageUpdate = z.infer<typeof pageUpdateSchema>;

/** Slug informado ou, na falta dele, gerado do nome/título. */
export function slugOr(slug: string | undefined, from: string): string {
  return slug ?? (slugify(from) || 'pagina');
}

export interface Space {
  id: string;
  workspaceId: string;
  name: string;
  slug: string;
  description: string | null;
  /** Restrito (ADR 0025): só as pessoas escolhidas, além de admins e dono, veem o space. */
  restricted: boolean;
}

/** Acesso a um space: aberto a todo o workspace ou restrito a algumas pessoas (ADR 0025). */
export const spaceAccessSchema = z.object({
  restricted: z.boolean(),
  userIds: z.array(z.string().min(1)).max(1000),
});
export type SpaceAccessSettings = z.infer<typeof spaceAccessSchema>;

/** Acesso atual: `userIds` já entrou; `pendingIds` foi convidado e ainda não respondeu (ADR 0028). */
export interface SpaceAccess extends SpaceAccessSettings {
  pendingIds: string[];
}

/** Pessoa que vê um space e pode ser mencionada nas páginas dele (ADR 0028). */
export interface SpacePerson {
  id: string;
  name: string;
}

/** Página como aparece na árvore (sem conteúdo). */
export interface PageNode {
  id: string;
  spaceId: string;
  parentId: string | null;
  title: string;
  slug: string;
  position: number;
}

/** Uma exclusão que dá para desfazer: a página com as subpáginas, ou o space com as páginas. */
export interface TrashItem {
  type: 'page' | 'space';
  id: string;
  label: string;
  spaceId: string;
  spaceName: string;
  deletedAt: string;
  deletedBy: string | null;
  /** Páginas que voltam junto, contando a própria, e quantas delas voltam publicadas. */
  pages: number;
  published: number;
}

/** Nó da árvore: a página (com o que mais ela carregar, ex.: dados do índice) e os filhos. */
export type TreeNode<T extends PageNode> = T & { children: TreeNode<T>[] };
export type PageTreeNode = TreeNode<PageNode>;

/** Monta a árvore a partir da lista plana; filhos de pais ausentes sobem para a raiz. */
export function buildPageTree<T extends PageNode>(pages: T[]): TreeNode<T>[] {
  const nodes = new Map(pages.map((p) => [p.id, { ...p, children: [] as TreeNode<T>[] }]));
  const roots: TreeNode<T>[] = [];
  for (const node of nodes.values()) {
    const parent = node.parentId ? nodes.get(node.parentId) : undefined;
    (parent ? parent.children : roots).push(node);
  }
  const sort = (list: TreeNode<T>[]) => {
    list.sort((a, b) => a.position - b.position || a.title.localeCompare(b.title, 'pt-BR'));
    for (const n of list) sort(n.children);
  };
  sort(roots);
  return roots;
}

// Importação de Markdown (issue #128): cada arquivo vira uma página no Staging do space.
export const MAX_IMPORT_FILES = 50;
/** O corpo JSON do server aceita até 5 MB: o lote inteiro fica abaixo disso. */
export const MAX_IMPORT_TOTAL_CHARS = 4_000_000;

export const pageImportSchema = z.object({
  parentId: z.string().min(1).nullable().optional(),
  files: z
    .array(
      z.object({
        name: z.string().trim().min(1).max(255),
        markdown: z.string(),
      }),
    )
    .min(1, 'Escolha ao menos um arquivo.')
    .max(MAX_IMPORT_FILES, `Importe no máximo ${MAX_IMPORT_FILES} arquivos por vez.`)
    .refine(
      (files) =>
        files.reduce((total, file) => total + file.markdown.length, 0) <= MAX_IMPORT_TOTAL_CHARS,
      'Os arquivos passam de 4 MB juntos. Importe em lotes menores.',
    ),
});
export type PageImport = z.infer<typeof pageImportSchema>;

// Import do export do Notion (ADR 0022): o .zip "Markdown & CSV" vai inteiro para o server.
export const MAX_NOTION_ZIP_BYTES = 50 * 1024 * 1024;

/** Resumo do import do Notion. */
export interface NotionImportResult {
  pages: number;
  /** Imagens e anexos importados. */
  attached: number;
  /** Imagens e anexos que ficaram de fora: grandes demais ou ausentes do zip. */
  images: number;
  files: number;
  /** Páginas que o editor não aceitou como Markdown e entraram como texto simples. */
  asText: number;
}

/** Título da página importada: o nome do arquivo sem pasta e sem a extensão .md/.markdown. */
export function importTitle(fileName: string): string {
  const base = fileName.split(/[\\/]/).pop() ?? fileName;
  const title = base.replace(/\.(md|markdown)$/i, '').trim();
  return (title || 'Sem título').slice(0, 160);
}

/**
 * Tira o `# Título` do começo do Markdown quando ele repete o título da página (comum em arquivos
 * exportados do Obsidian ou do próprio Tramaki), para o título não aparecer duas vezes.
 */
export function stripTitleHeading(markdown: string, title: string): string {
  const match = /^\uFEFF?\s*#\s+(.+?)\s*#*\s*(?:\r?\n|$)/.exec(markdown);
  if (!match || match[1]!.trim().toLowerCase() !== title.trim().toLowerCase()) return markdown;
  return markdown.slice(match[0].length).replace(/^\s*\n/, '');
}
