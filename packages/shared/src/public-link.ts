import { z } from 'zod';

/** `PUT /workspaces/:id/public-links`: o admin permite (ou não) links públicos no workspace (ADR 0041). */
export const publicLinksSchema = z.object({ enabled: z.boolean() });

/** O que o admin vê: a chave do workspace e todos os links que existem. */
export interface PublicLinks {
  enabled: boolean;
  links: { pageId: string; title: string; createdBy: string; createdAt: string }[];
}

export interface PublicLink {
  token: string;
  createdBy: string;
  createdAt: string;
}

/** Link de uma página, para quem aprova publicações. */
export interface PagePublicLink {
  /** Falso quando o admin não permite, o space é restrito ou a página não está publicada. */
  available: boolean;
  link: PublicLink | null;
}

/** O que qualquer pessoa com o link recebe, sem conta. */
export interface SharedPage {
  title: string;
  content: Record<string, unknown>;
  publishedAt: string;
}
