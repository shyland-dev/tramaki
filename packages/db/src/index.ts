import { join } from 'node:path';
import { drizzle } from 'drizzle-orm/node-postgres';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import * as schema from './schema/index.ts';

// Cria o client Drizzle. A URL vem de quem chama (server ou collab), lida do ambiente.
export function createDb(databaseUrl: string) {
  return drizzle(databaseUrl, { schema });
}

export type Db = ReturnType<typeof createDb>;

// Aplica as migrations versionadas em packages/db/migrations. Só o server chama, na subida.
export async function runMigrations(db: Db): Promise<void> {
  await migrate(db, { migrationsFolder: join(import.meta.dirname, '..', 'migrations') });
}

export { schema };

// Operadores do Drizzle reexportados: os apps usam a mesma instância do drizzle-orm deste pacote.
export {
  arrayContains,
  and,
  asc,
  desc,
  eq,
  gt,
  inArray,
  notInArray,
  isNotNull,
  lte,
  isNull,
  like,
  lt,
  ne,
  not,
  or,
  sql,
  type SQL,
} from 'drizzle-orm';
