import { createDb, runMigrations, schema } from '@tramaki/db';

// Aplica as migrations uma vez antes de todos os testes (os arquivos rodam em paralelo).
export default async function setup(): Promise<void> {
  if (!process.env.DATABASE_URL) return;
  const db = createDb(process.env.DATABASE_URL);
  await runMigrations(db);
  // A chave privada do JWKS é cifrada com o BETTER_AUTH_SECRET: chaves de outro segredo (rodadas
  // antigas) não decifram mais. Os testes usam TEST_AUTH_SECRET e geram uma chave nova.
  await db.delete(schema.jwks);
  await db.$client.end();
}
