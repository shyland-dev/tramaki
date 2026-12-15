// Busca semântica (ADR 0027): trechos de cada página com o embedding do modelo local, por camada.
// O índice é derivado do conteúdo (rascunho/revisão/produção) e pode ser refeito a qualquer hora.
import { index, integer, pgTable, text, unique, vector } from 'drizzle-orm/pg-core';
import { page } from './wiki.ts';
import { workspace } from './workspace.ts';

/** Dimensões do paraphrase-multilingual-MiniLM-L12-v2. Trocar de modelo exige migration e reindexar tudo. */
export const EMBEDDING_DIMENSIONS = 384;

export const pageChunk = pgTable(
  'page_chunk',
  {
    id: text('id').primaryKey(),
    workspaceId: text('workspace_id')
      .notNull()
      .references(() => workspace.id, { onDelete: 'cascade' }),
    pageId: text('page_id')
      .notNull()
      .references(() => page.id, { onDelete: 'cascade' }),
    /** Camada: staging (o que está escrito agora) ou production (a revisão publicada). */
    stage: text('stage').notNull(),
    /** Posição do trecho na página (0, 1, 2...). */
    position: integer('position').notNull(),
    /** sha256 do modelo + título + conteúdo da página na camada: igual ao atual, nada a reindexar. */
    contentHash: text('content_hash').notNull(),
    /** Texto do trecho, mostrado como resumo no resultado. */
    text: text('text').notNull(),
    embedding: vector('embedding', { dimensions: EMBEDDING_DIMENSIONS }).notNull(),
  },
  (table) => [
    unique('page_chunk_position_unique').on(table.pageId, table.stage, table.position),
    index('page_chunk_workspace_idx').on(table.workspaceId, table.stage),
    index('page_chunk_embedding_idx').using('hnsw', table.embedding.op('vector_cosine_ops')),
  ],
);
