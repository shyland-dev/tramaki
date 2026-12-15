import { Inject, Injectable } from '@nestjs/common';
import { sql, type Db } from '@tramaki/db';
import { type SearchHit, type SearchStage, searchSnippet, searchTerms } from '@tramaki/shared';
import { DB } from '../db/db.token.js';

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
  constructor(@Inject(DB) private readonly db: Db) {}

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
    const hidden = hiddenSpaces.size
      ? sql`and space_id not in (${sql.join(
          [...hiddenSpaces].map((id) => sql`${id}`),
          sql`, `,
        )})`
      : sql``;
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
}

/** Conteúdo atual do Staging de cada página não excluída do workspace. */
function stagingContent(workspaceId: string) {
  return sql`
    select p.id as page_id, p.space_id, p.title,
      coalesce(
        case when d.page_id is not null and (h.page_id is null or d.updated_at >= h.created_at)
          then d.content_md end,
        h.content_md,
        ''
      ) as content_md
    from page p
    left join (
      select distinct on (page_id) page_id, content_md, created_at
      from revision where workspace_id = ${workspaceId}
      order by page_id, number desc
    ) h on h.page_id = p.id
    left join (
      select distinct on (page_id) page_id, content_md, updated_at
      from collab_session where workspace_id = ${workspaceId} and content_md is not null
      order by page_id, created_at desc
    ) d on d.page_id = p.id
    where p.workspace_id = ${workspaceId} and p.deleted_at is null
  `;
}

/** Revisão publicada de cada página não excluída do workspace. */
function productionContent(workspaceId: string) {
  return sql`
    select p.id as page_id, p.space_id, p.title, r.content_md
    from production_head ph
    join page p on p.id = ph.page_id
    join revision r on r.id = ph.revision_id
    where ph.workspace_id = ${workspaceId} and p.deleted_at is null
  `;
}
