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
