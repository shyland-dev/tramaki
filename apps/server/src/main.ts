import { createDb, runMigrations } from '@tramaki/db';
import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module.js';
import { createAuth } from './auth/auth.js';
import { authConfig } from './auth/auth-config.js';
import { mountOAuthDiscovery } from './auth/oauth-discovery.js';
import { loadEnv } from './config.js';
import { createMailer } from './mail/mailer.js';

const env = loadEnv();
const db = createDb(env.DATABASE_URL);
await runMigrations(db);

const mailer = createMailer(env);
const auth = createAuth(env, db, mailer);

// O body parser fica com o AuthModule, que o religa para as rotas fora do Better Auth.
const app = await NestFactory.create(
  AppModule.forRoot({
    auth,
    authConfig: authConfig(env, Boolean(mailer)),
    db,
    collabSecret: env.COLLAB_SECRET,
  }),
  {
    bodyParser: false,
  },
);
app.setGlobalPrefix('api');
mountOAuthDiscovery(app, auth);
app.enableShutdownHooks();
await app.listen(env.SERVER_PORT);
