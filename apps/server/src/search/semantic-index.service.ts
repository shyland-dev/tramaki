import { createHash, randomUUID } from 'node:crypto';
import {
  Inject,
  Injectable,
  Logger,
  type OnApplicationBootstrap,
  type OnApplicationShutdown,
} from '@nestjs/common';
import { and, eq, isNull, schema, sql, type Db } from '@tramaki/db';
import { SEARCH_STAGES, type SearchStage } from '@tramaki/shared';
import { DB } from '../db/db.token.js';
import { onPageChange } from '../events/workspace-events.js';
import { chunkMarkdown } from './chunks.js';
import { productionContent, stagingContent } from './content.js';
import { EMBEDDER } from './embedder.token.js';
import { EMBEDDING_MODEL, type Embedder } from './embedder.js';

const { page, pageChunk } = schema;
/** Trechos por execução do modelo (lotes maiores aumentam o pico de memória). */
const BATCH = 4;

/**
 * Índice da busca semântica (ADR 0027): mantém `page_chunk` igual ao conteúdo atual de cada página,
 * nas duas camadas. Reindexa quando a auditoria avisa que a página mudou e, na subida do server,
 * varre tudo (`sweep`) para pegar o que mudou com o server parado. O hash do conteúdo evita
 * recalcular o que não mudou. Uma página por vez, em segundo plano.
 */
@Injectable()
export class SemanticIndex implements OnApplicationBootstrap, OnApplicationShutdown {
  private readonly logger = new Logger(SemanticIndex.name);
  /** Páginas à espera: pageId → workspaceId. */
  private readonly pending = new Map<string, string>();
  private draining?: Promise<void>;
  private unsubscribe?: () => void;

  constructor(
    @Inject(DB) private readonly db: Db,
    @Inject(EMBEDDER) private readonly embedder: Embedder | null,
  ) {}

  onApplicationBootstrap(): void {
    if (!this.embedder) return;
    this.unsubscribe = onPageChange((workspaceId, pageId) => this.enqueue(workspaceId, pageId));
  }

  onApplicationShutdown(): void {
    this.unsubscribe?.();
    this.pending.clear();
  }

  /** Põe todas as páginas na fila (as que não mudaram saem rápido pelo hash). */
  async sweep(): Promise<void> {
    if (!this.embedder) return;
    const rows = await this.db
      .select({ id: page.id, workspaceId: page.workspaceId })
      .from(page)
      .where(isNull(page.deletedAt));
    for (const row of rows) this.enqueue(row.workspaceId, row.id);
    // Trechos de páginas excluídas (soft delete) saem do índice.
    await this.db.execute(
      sql`delete from page_chunk c using page p where p.id = c.page_id and p.deleted_at is not null`,
    );
  }

  enqueue(workspaceId: string, pageId: string): void {
    if (!this.embedder) return;
    this.pending.set(pageId, workspaceId);
    this.kick();
  }

  private kick(): void {
    this.draining ??= this.drain().finally(() => {
      this.draining = undefined;
      // Algo pode ter entrado entre o fim do laço e este ponto.
      if (this.pending.size) this.kick();
    });
  }

  /** Espera a fila esvaziar (testes e desligamento). */
  async idle(): Promise<void> {
    while (this.draining) await this.draining;
  }

  private async drain(): Promise<void> {
    for (const [pageId, workspaceId] of this.pending) {
      this.pending.delete(pageId);
      try {
        await this.indexPage(workspaceId, pageId);
      } catch (error) {
        // Uma página com problema não para a fila; a próxima mudança ou subida tenta de novo.
        this.logger.warn(`falha ao indexar a página ${pageId}: ${(error as Error).message}`);
      }
    }
  }

  async indexPage(workspaceId: string, pageId: string): Promise<void> {
    for (const stage of SEARCH_STAGES) await this.indexStage(workspaceId, pageId, stage);
  }

  private async indexStage(workspaceId: string, pageId: string, stage: SearchStage) {
    const content = stage === 'production' ? productionContent : stagingContent;
    const result = await this.db.execute<{ title: string; content_md: string | null }>(
      content(workspaceId, pageId),
    );
    const current = result.rows[0];
    const where = and(eq(pageChunk.pageId, pageId), eq(pageChunk.stage, stage));
    if (!current) {
      // Excluída ou sem versão publicada: nada desta camada no índice.
      await this.db.delete(pageChunk).where(where);
      return;
    }
    const markdown = current.content_md ?? '';
    const hash = createHash('sha256')
      .update(`${EMBEDDING_MODEL}\n${current.title}\n${markdown}`)
      .digest('hex');
    const [existing] = await this.db
      .select({ hash: pageChunk.contentHash })
      .from(pageChunk)
      .where(where)
      .limit(1);
    if (existing?.hash === hash) return;

    const texts = chunkMarkdown(markdown);
    const vectors: Float32Array[] = [];
    for (let start = 0; start < texts.length; start += BATCH) {
      const batch = texts.slice(start, start + BATCH);
      // O título entra em todo trecho: "Férias" ajuda a achar o parágrafo sobre o pedido.
      vectors.push(...(await this.embedder!.passages(batch.map((t) => `${current.title}\n${t}`))));
    }
    await this.db.transaction(async (tx) => {
      await tx.delete(pageChunk).where(where);
      await tx.insert(pageChunk).values(
        texts.map((text, position) => ({
          id: randomUUID(),
          workspaceId,
          pageId,
          stage,
          position,
          contentHash: hash,
          text,
          embedding: Array.from(vectors[position]!),
        })),
      );
    });
  }
}
