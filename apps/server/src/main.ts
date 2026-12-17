import { createDb, runMigrations } from '@tramaki/db';
import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module.js';
import { adminConfig } from './admin/instance.js';
import { createAuth } from './auth/auth.js';
import { authConfig } from './auth/auth-config.js';
import { mountOAuthDiscovery } from './auth/oauth-discovery.js';
import { loadEnv } from './config.js';
import { createGitHubApp } from './integrations/github-app.js';
import { createBitbucket } from './integrations/bitbucket.js';
import { createJira } from './integrations/jira.js';
import { createMailer } from './mail/mailer.js';
import { createEmbedder } from './search/embedder.js';
import { SemanticIndex } from './search/semantic-index.service.js';

const env = loadEnv();
const db = createDb(env.DATABASE_URL);
await runMigrations(db);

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
    githubApp: createGitHubApp(env),
    jira: createJira(env),
    bitbucket: createBitbucket(env),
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
