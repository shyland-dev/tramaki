import { defineConfig } from 'drizzle-kit';

// A conexão vem só de variável de ambiente (ver .env.example na raiz).
const url = process.env.DATABASE_URL;
if (!url) {
  throw new Error('DATABASE_URL não definida');
}

export default defineConfig({
  dialect: 'postgresql',
  schema: './src/schema/index.ts',
  out: './migrations',
  dbCredentials: { url },
});
