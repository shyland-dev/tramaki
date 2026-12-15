import { Inject, Injectable, NotFoundException } from '@nestjs/common';
import { sql, type Db } from '@tramaki/db';
import { type SearchHit, type SearchStage, searchSnippet, searchTerms } from '@tramaki/shared';
import { DB } from '../db/db.token.js';
import { chunkSnippet } from './chunks.js';
import { productionContent, stagingContent } from './content.js';
import { EMBEDDER } from './embedder.token.js';
import type { Embedder } from './embedder.js';

// Acentos tirados no banco do mesmo jeito que o `foldText` faz no TypeScript. `translate` é nativo e
// imutável: dispensa a extensão `unaccent`, que exige permissão para CREATE EXTENSION (ADR 0014).
const ACCENTED = 'áàâãäåéèêëíìîïóòôõöúùûüçñýÿ';
const PLAIN = 'aaaaaaeeeeiiiiooooouuuucnyy';
const fold = (expr: ReturnType<typeof sql>) =>
  sql`translate(lower(${expr}), ${ACCENTED}, ${PLAIN})`;

/**
 * Busca full-text do workspace (título com peso maior que o conteúdo), no dicionário português,
 * sem acentos e por prefixo. Staging = o que está escrito agora (rascunho da sessão mais recente,
 * se for mais novo que a última revisão, como no ADR 0008); Produção = a revisão publicada.
 */
@Injectable()
export class SearchService {
  constructor(
    @Inject(DB) private readonly db: Db,
    @Inject(EMBEDDER) private readonly embedder: Embedder | null,
  ) {}

  /** `hiddenSpaces`: spaces restritos que a pessoa não vê (ADR 0025), filtrados antes do limite. */
  async search(
    workspaceId: string,
    query: string,
    stage: SearchStage,
    hiddenSpaces: ReadonlySet<string> = new Set(),
    limit = 20,
  ) {
    const terms = searchTerms(query);
    if (!terms.length) return [];
    // Só letras e números (searchTerms), então a sintaxe do tsquery fica fechada aqui.
    const tsquery = terms.map((term) => `${term}:*`).join(' & ');
    const content =
      stage === 'production' ? productionContent(workspaceId) : stagingContent(workspaceId);
    const hidden = notInSpaces(sql`space_id`, hiddenSpaces);
    const result = await this.db.execute<{
      page_id: string;
      space_id: string;
      title: string;
      content_md: string;
    }>(sql`
      with current as (${content}),
      ranked as (
        select page_id, space_id, title, content_md,
          setweight(to_tsvector('portuguese', ${fold(sql`title`)}), 'A') ||
          setweight(to_tsvector('portuguese', ${fold(sql`content_md`)}), 'B') as document
        from current
      )
      select page_id, space_id, title, content_md
      from ranked, to_tsquery('portuguese', ${tsquery}) as query
      where document @@ query ${hidden}
      order by ts_rank(document, query) desc, title
      limit ${limit}
    `);
    return result.rows.map((row): SearchHit => ({
      pageId: row.page_id,
      spaceId: row.space_id,
      title: row.title,
      snippet: searchSnippet(row.content_md, terms),
    }));
  }

  /**
   * Busca por significado (ADR 0027): o embedding da pergunta contra os trechos indexados da camada;
   * cada página vale pelo trecho mais parecido, que vira o resumo. Até 10 páginas, da mais parecida
   * para a menos. Sem limite de corte: o resultado é "as mais parecidas", não "as que contêm".
   */
  async semantic(
    workspaceId: string,
    query: string,
    stage: SearchStage,
    hiddenSpaces: ReadonlySet<string> = new Set(),
    limit = 10,
  ): Promise<SearchHit[]> {
    if (!this.embedder) throw new NotFoundException('A busca semântica está desligada.');
    const vector = JSON.stringify(Array.from(await this.embedder.query(query)));
    const result = await this.db.execute<{
      page_id: string;
      space_id: string;
      title: string;
      text: string;
    }>(sql`
      select page_id, space_id, title, text from (
        select distinct on (c.page_id) c.page_id, p.space_id, p.title, c.text,
          c.embedding <=> ${vector}::vector as distance
        from page_chunk c
        join page p on p.id = c.page_id
        where c.workspace_id = ${workspaceId} and c.stage = ${stage} and p.deleted_at is null
          ${notInSpaces(sql`p.space_id`, hiddenSpaces)}
        order by c.page_id, distance
      ) best
      order by distance
      limit ${limit}
    `);
    return result.rows.map((row) => ({
      pageId: row.page_id,
      spaceId: row.space_id,
      title: row.title,
      snippet: chunkSnippet(row.text),
    }));
  }
}

/** Filtro dos spaces restritos que a pessoa não vê (ADR 0025). */
function notInSpaces(column: ReturnType<typeof sql>, spaces: ReadonlySet<string>) {
  if (!spaces.size) return sql``;
  return sql`and ${column} not in (${sql.join(
    [...spaces].map((id) => sql`${id}`),
    sql`, `,
  )})`;
}
