import { drizzle } from 'drizzle-orm/node-postgres';
import * as schema from './schema/index.ts';

// Cria o client Drizzle. A URL vem de quem chama (server ou collab), lida do ambiente.
export function createDb(databaseUrl: string) {
  return drizzle(databaseUrl, { schema });
}

export type Db = ReturnType<typeof createDb>;
export { schema };
