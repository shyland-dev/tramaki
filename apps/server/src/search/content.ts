import { sql } from '@tramaki/db';

// Conteúdo atual de cada camada, usado pela busca full-text (ADR 0014) e pela semântica (ADR 0027).
// `pageId` restringe a uma página (indexação semântica de uma página só).

const onlyPage = (pageId?: string) => (pageId ? sql`and p.id = ${pageId}` : sql``);
const onlyPageRows = (pageId?: string) => (pageId ? sql`and page_id = ${pageId}` : sql``);

/** Conteúdo atual do Staging de cada página não excluída do workspace. */
export function stagingContent(workspaceId: string, pageId?: string) {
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
      from revision where workspace_id = ${workspaceId} ${onlyPageRows(pageId)}
      order by page_id, number desc
    ) h on h.page_id = p.id
    left join (
      select distinct on (page_id) page_id, content_md, updated_at
      from collab_session
      where workspace_id = ${workspaceId} and content_md is not null ${onlyPageRows(pageId)}
      order by page_id, created_at desc
    ) d on d.page_id = p.id
    where p.workspace_id = ${workspaceId} and p.deleted_at is null ${onlyPage(pageId)}
  `;
}

/** Revisão publicada de cada página não excluída do workspace. */
export function productionContent(workspaceId: string, pageId?: string) {
  return sql`
    select p.id as page_id, p.space_id, p.title, r.content_md
    from production_head ph
    join page p on p.id = ph.page_id
    join revision r on r.id = ph.revision_id
    where ph.workspace_id = ${workspaceId} and p.deleted_at is null ${onlyPage(pageId)}
  `;
}
