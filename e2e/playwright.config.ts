import { randomBytes } from 'node:crypto';
import { resolve } from 'node:path';
import { defineConfig, devices } from '@playwright/test';

// E2E contra o app de verdade: server e collab já buildados (`pnpm build`) e o web pelo `ng serve`.
// Portas e banco por variável de ambiente, para não colidir com o dev (ver .env.example).
const root = resolve(import.meta.dirname, '..');
const port = {
  web: Number(process.env.E2E_WEB_PORT ?? 4400),
  server: Number(process.env.E2E_SERVER_PORT ?? 3400),
  collab: Number(process.env.E2E_COLLAB_PORT ?? 1400),
};
const databaseUrl = process.env.DATABASE_URL ?? 'postgres://tramaki:tramaki@127.0.0.1:5433/tramaki';
const baseURL = `http://localhost:${port.web}`;

// Segredos só desta execução: gerados na hora, nunca gravados nem impressos.
const collabSecret = randomBytes(32).toString('hex');
const backend = {
  DATABASE_URL: databaseUrl,
  SERVER_PORT: String(port.server),
  COLLAB_PORT: String(port.collab),
  COLLAB_SECRET: collabSecret,
};
const ci = !!process.env.CI;

// Admins da instalação (ADR 0030). Um email por tentativa: a nova tentativa cria outra conta. Os
// workers herdam a variável e montam o mesmo email em `adminEmail` (helpers.ts).
process.env.E2E_RUN ??= String(Date.now());
const adminEmails = ['admin', 'a11y', 'rules', 'config', 'brand', 'palette', 'zoom']
  .flatMap((who) => [0, 1, 2].map((retry) => `${who}-${process.env.E2E_RUN}-${retry}@example.com`))
  .join(',');

export default defineConfig({
  testDir: './tests',
  fullyParallel: false,
  workers: 1,
  retries: ci ? 1 : 0,
  timeout: 60_000,
  expect: { timeout: 10_000 },
  reporter: ci ? [['github'], ['list']] : 'list',
  use: {
    baseURL,
    locale: 'pt-BR',
    // Trace só na nova tentativa do CI: gravar sempre custa CPU.
    trace: ci ? 'on-first-retry' : 'off',
  },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],
  webServer: [
    {
      name: 'server',
      command: 'node --enable-source-maps dist/main.js',
      cwd: resolve(root, 'apps/server'),
      url: `http://localhost:${port.server}/api/health`,
      env: {
        ...backend,
        PUBLIC_URL: baseURL,
        ADMIN_EMAILS: adminEmails,
        BETTER_AUTH_SECRET: randomBytes(32).toString('hex'),
      },
      timeout: 60_000,
    },
    {
      name: 'collab',
      command: 'node dist/main.js',
      cwd: resolve(root, 'apps/collab'),
      port: port.collab,
      // Fecha a sessão logo depois que todos saem, para o teste não esperar 30 s.
      env: { ...backend, COLLAB_CLOSE_DELAY_SECONDS: '2' },
      timeout: 30_000,
    },
    {
      name: 'web',
      command: `node node_modules/@angular/cli/bin/ng.js serve --port ${port.web}`,
      cwd: resolve(root, 'apps/web'),
      url: baseURL,
      env: {
        SERVER_PORT: String(port.server),
        COLLAB_PORT: String(port.collab),
        NG_CLI_ANALYTICS: 'false',
      },
      timeout: 180_000,
    },
  ],
});
