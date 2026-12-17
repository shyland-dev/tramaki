import { createDb, runMigrations } from '@tramaki/db';
import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module.js';
import { InstanceConfig } from './admin/instance-config.js';
import { adminConfig } from './admin/instance.js';
import { createAuth } from './auth/auth.js';
import { authConfig } from './auth/auth-config.js';
import { mountOAuthDiscovery } from './auth/oauth-discovery.js';
import { loadEnv } from './config.js';
import { createMailer } from './mail/mailer.js';
import { createEmbedder } from './search/embedder.js';
import { GitPublishService } from './git/git-publish.service.js';
import { pushSubject } from './push/web-push.js';
import { ReviewsService } from './reviews/reviews.service.js';
import { WebhooksService } from './webhooks/webhooks.service.js';
import { SemanticIndex } from './search/semantic-index.service.js';

const base = loadEnv();
const db = createDb(base.DATABASE_URL);
await runMigrations(db);
// Email e integrações salvos no /admin completam o que falta no .env (ADR 0030).
const config = new InstanceConfig(db, base);
await config.load();
const env = config.effective();

const mailer = createMailer(env);
const auth = createAuth(env, db, mailer);
const embedder = createEmbedder(env);

// O body parser fica com o AuthModule, que o religa para as rotas fora do Better Auth.
const app = await NestFactory.create(
  AppModule.forRoot({
    auth,
    authConfig: authConfig(env, Boolean(mailer), Boolean(embedder)),
    db,
    admins: adminConfig(env, Boolean(mailer)),
    collabSecret: env.COLLAB_SECRET,
    mcpRateLimit: env.MCP_RATE_LIMIT,
    updates: { version: env.TRAMAKI_VERSION, check: env.UPDATE_CHECK },
    push: { subject: pushSubject(env.PUBLIC_URL), fetch },
    webhooks: {
      publicUrl: new URL(env.PUBLIC_URL).origin,
      allowPrivate: env.WEBHOOK_PRIVATE_NETWORK,
    },
    config,
    integrationSecret: env.BETTER_AUTH_SECRET,
    embedder,
  }),
  {
    bodyParser: false,
  },
);
// O MCP fica em /mcp, onde os clientes procuram (ADR 0013).
app.setGlobalPrefix('api', { exclude: ['mcp'] });
mountOAuthDiscovery(app, auth);
app.enableShutdownHooks();
await app.listen(env.SERVER_PORT);
// Índice da busca semântica em segundo plano: pega o que mudou enquanto o server estava parado.
void app.get(SemanticIndex).sweep();
// Envio do Publicado para o Git: o que foi publicado com o server parado.
void app.get(GitPublishService).sweep();
// Revisões que venceram com o server parado (ADR 0039).
void app.get(ReviewsService).check();
// Avisos externos que ficaram na fila (ADR 0042).
void app.get(WebhooksService).deliver();
