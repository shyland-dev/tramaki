import { createDb, runMigrations } from '@tramaki/db';
import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module.js';
import { createAuth } from './auth/auth.js';
import { loadEnv } from './config.js';
import { createMailer } from './mail/mailer.js';

const env = loadEnv();
const db = createDb(env.DATABASE_URL);
await runMigrations(db);

const auth = createAuth(env, db, createMailer(env));

// O body parser fica com o AuthModule, que o religa para as rotas fora do Better Auth.
const app = await NestFactory.create(AppModule.forRoot(auth), { bodyParser: false });
app.setGlobalPrefix('api');
app.enableShutdownHooks();
await app.listen(env.SERVER_PORT);
