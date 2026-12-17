import { z } from 'zod';

// Variáveis vazias no .env contam como não definidas.
const optional = z
  .string()
  .trim()
  .optional()
  .transform((value) => value || undefined);

function splitList(value: string | undefined): string[] {
  return (value ?? '')
    .split(',')
    .map((item) => item.trim())
    .filter(Boolean);
}

const envSchema = z.object({
  SERVER_PORT: z.coerce.number().int().positive().default(3000),
  DATABASE_URL: z.url(),
  // URL pública do app (web e API no mesmo domínio). Base dos links de auth e origem confiável.
  PUBLIC_URL: z.url().default('http://localhost:4200'),
  BETTER_AUTH_SECRET: z.string().min(32, 'BETTER_AUTH_SECRET precisa de ao menos 32 caracteres'),
  // Segredo compartilhado com o collab: ele avisa o server quando a última pessoa sai de uma sessão.
  COLLAB_SECRET: z.string().min(32, 'COLLAB_SECRET precisa de ao menos 32 caracteres'),

  GITHUB_CLIENT_ID: optional,
  GITHUB_CLIENT_SECRET: optional,
  GOOGLE_CLIENT_ID: optional,
  GOOGLE_CLIENT_SECRET: optional,
  MICROSOFT_CLIENT_ID: optional,
  MICROSOFT_CLIENT_SECRET: optional,
  MICROSOFT_TENANT_ID: optional,

  // GitHub App das integrações (ADR 0019), diferente do OAuth de login acima. Opcional: sem as
  // cinco variáveis a integração some da tela.
  GITHUB_APP_ID: optional,
  GITHUB_APP_SLUG: optional,
  GITHUB_APP_PRIVATE_KEY: optional,
  GITHUB_APP_CLIENT_ID: optional,
  GITHUB_APP_CLIENT_SECRET: optional,
  // GitLab (ADR 0032): app OAuth do gitlab.com ou do GitLab da empresa (GITLAB_URL). Sem o par, some.
  GITLAB_CLIENT_ID: optional,
  GITLAB_CLIENT_SECRET: optional,
  GITLAB_URL: optional,
  // Jira Cloud (ADR 0019): app OAuth 2.0 (3LO) da Atlassian. Sem as duas, a integração some.
  JIRA_CLIENT_ID: optional,
  JIRA_CLIENT_SECRET: optional,
  // Bitbucket Cloud (ADR 0019): consumer OAuth do workspace do Bitbucket. Sem as duas, some.
  BITBUCKET_CLIENT_ID: optional,
  BITBUCKET_CLIENT_SECRET: optional,

  // Admins da instalação (ADR 0030): emails separados por vírgula. Vazio: ninguém vê o /admin.
  ADMIN_EMAILS: optional.transform(splitList),

  SMTP_HOST: optional,
  SMTP_PORT: z.coerce.number().int().positive().default(587),
  SMTP_SECURE: z
    .enum(['true', 'false'])
    .default('false')
    .transform((value) => value === 'true'),
  SMTP_USER: optional,
  SMTP_PASSWORD: optional,
  SMTP_FROM: optional,

  // Proxies na frente do server (IPs ou CIDRs, separados por vírgula). Com eles, o IP do cliente sai do
  // X-Forwarded-For (rate limit do login e do reset). Vazio: só vale um X-Forwarded-For de um IP só.
  // Versão instalada (o build da imagem preenche; ex.: 0.1.0). `dev` desliga o aviso de release nova.
  TRAMAKI_VERSION: z.string().trim().min(1).default('dev'),
  // Perguntar ao GitHub, a cada 12 h, se saiu release nova (aviso no rodapé). `false` desliga.
  UPDATE_CHECK: z
    .enum(['true', 'false'])
    .default('true')
    .transform((value) => value === 'true'),

  // Avisos externos (ADR 0042) para endereços da rede interna e http. Desligado: só https na internet.
  WEBHOOK_PRIVATE_NETWORK: z
    .enum(['true', 'false'])
    .default('false')
    .transform((value) => value === 'true'),

  // Login por SSO (OIDC/SAML) configurado por workspace (ADR 0026). Livre no self-host; `false` desliga.
  SSO_ENABLED: z
    .enum(['true', 'false'])
    .default('true')
    .transform((value) => value === 'true'),

  // Busca semântica com modelo local (ADR 0027). `false` desliga e não carrega o modelo (~250 MB de RAM).
  SEMANTIC_SEARCH: z
    .enum(['true', 'false'])
    .default('true')
    .transform((value) => value === 'true'),
  // Pasta do modelo (model.onnx e tokenizer). A imagem já traz; no dev: pnpm --filter @tramaki/server model:download.
  SEMANTIC_MODEL_DIR: z.string().default('models/paraphrase-multilingual-minilm'),

  // Pedidos por minuto ao /mcp por agente (pessoa + app). Acima disso, 429.
  MCP_RATE_LIMIT: z.coerce.number().int().positive().default(120),

  TRUSTED_PROXIES: optional.transform(splitList),
});

export type Env = z.infer<typeof envSchema>;

// Lê e valida o ambiente. Em erro, lista só os nomes das variáveis (nunca os valores).
export function loadEnv(source: NodeJS.ProcessEnv = process.env): Env {
  const result = envSchema.safeParse(source);
  if (!result.success) {
    const issues = result.error.issues.map(
      (issue) => `- ${issue.path.join('.')}: ${issue.message}`,
    );
    throw new Error(`Configuração inválida:\n${issues.join('\n')}`);
  }
  return result.data;
}
