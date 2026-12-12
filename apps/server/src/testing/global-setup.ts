import { createDb, runMigrations } from '@tramaki/db';

// Aplica as migrations uma vez antes de todos os testes (os arquivos rodam em paralelo).
export default async function setup(): Promise<void> {
  if (!process.env.DATABASE_URL) return;
  const db = createDb(process.env.DATABASE_URL);
  await runMigrations(db);
  await db.$client.end();
}
