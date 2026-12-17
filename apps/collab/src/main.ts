import { createDb } from '@tramaki/db';
import { createCollab } from './collab.ts';

// Config só por variáveis de ambiente (ver .env.example). As migrations ficam com o server.
const databaseUrl = process.env.DATABASE_URL;
if (!databaseUrl) throw new Error('DATABASE_URL não definida');
const secret = process.env.COLLAB_SECRET ?? '';
if (secret.length < 32) throw new Error('COLLAB_SECRET precisa de ao menos 32 caracteres');

const { server, sweep, recheck } = createCollab({
  db: createDb(databaseUrl),
  serverUrl: process.env.COLLAB_SERVER_URL || `http://localhost:${process.env.SERVER_PORT ?? 3000}`,
  secret,
  port: Number(process.env.COLLAB_PORT ?? 1234),
  closeDelayMs: Number(process.env.COLLAB_CLOSE_DELAY_SECONDS || 30) * 1000,
});

await server.listen();
const pending = await sweep();
console.log(
  `collab ouvindo na porta ${server.address.port} (${pending} sessão(ões) aberta(s) sem ninguém)`,
);

// Varredura periódica: fecha sessões abertas sem ninguém que escaparam do fechamento normal.
const sweepMinutes = Number(process.env.COLLAB_SWEEP_MINUTES || 10);
setInterval(() => {
  sweep().catch((error: unknown) => console.error('collab: varredura falhou:', String(error)));
}, sweepMinutes * 60_000).unref();

// Quem perdeu o acesso (conta bloqueada, fora do workspace) sai da edição ao vivo em até 1 minuto.
setInterval(() => {
  recheck().catch((error: unknown) => console.error('collab: conferência falhou:', String(error)));
}, 60_000).unref();
