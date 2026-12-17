import { sql, type SQL } from '@tramaki/db';

/** Busca por trecho, sem diferenciar maiúsculas, com os curingas do LIKE escapados. */
export function matches(q: string, ...columns: SQL[]): SQL {
  const pattern = `%${q.replace(/[\\%_]/g, '\\$&')}%`;
  return sql`(${sql.join(
    columns.map((column) => sql`${column} ilike ${pattern}`),
    sql` or `,
  )})`;
}
