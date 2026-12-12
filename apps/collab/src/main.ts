import { createDb } from '@tramaki/db';
import { createCollab } from './collab.ts';

// Config só por variáveis de ambiente (ver .env.example). As migrations ficam com o server.
const databaseUrl = process.env.DATABASE_URL;
if (!databaseUrl) throw new Error('DATABASE_URL não definida');

const server = createCollab({
  db: createDb(databaseUrl),
  serverUrl: process.env.COLLAB_SERVER_URL || `http://localhost:${process.env.SERVER_PORT ?? 3000}`,
  port: Number(process.env.COLLAB_PORT ?? 1234),
});

await server.listen();
console.log(`collab ouvindo na porta ${server.address.port}`);
