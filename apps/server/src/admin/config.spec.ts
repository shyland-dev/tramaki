import { generateKeyPairSync } from 'node:crypto';
import { schema } from '@tramaki/db';
import type {
  AdminList,
  ConfigGroupView,
  ConfigValues,
  InstanceEvent,
  IntegrationStatus,
} from '@tramaki/shared';
import { configProblems } from '@tramaki/shared';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { loadEnv } from '../config.js';
import type { Mail } from '../mail/mailer.js';
import { createTestApp, hasDatabase, type TestApp, uniqueEmail } from '../testing/test-app.js';
import { ConfigService } from './config.service.js';
import { InstanceConfig } from './instance-config.js';

const base = {
  DATABASE_URL: 'postgres://u:p@localhost:5432/db',
  BETTER_AUTH_SECRET: 'a'.repeat(32),
  COLLAB_SECRET: 'b'.repeat(32),
};

describe('InstanceConfig e o .env', () => {
  it('grupo completo no .env manda; SMTP_PORT sozinho não configura nada', () => {
    const env = loadEnv({
      ...base,
      JIRA_CLIENT_ID: 'id',
      JIRA_CLIENT_SECRET: 's',
      SMTP_PORT: '25',
    });
    const config = new InstanceConfig({} as never, env);
    expect(config.inEnv('jira')).toBe(true);
    expect(config.inEnv('bitbucket')).toBe(false);
    expect(config.inEnv('smtp')).toBe(false);
    const jira = config.views().find((view) => view.group === 'jira');
    expect(jira).toMatchObject({ source: 'env', values: {}, secrets: [] });
  });

  it('GitLab: o endereço é opcional, e trocar de servidor exige o segredo de novo', () => {
    const env = loadEnv({ ...base, GITLAB_CLIENT_ID: 'id', GITLAB_CLIENT_SECRET: 's' });
    expect(new InstanceConfig({} as never, env).inEnv('gitlab')).toBe(true);
    const config = new InstanceConfig({} as never, loadEnv(base));
    config['stored'].set('gitlab', { clientId: 'id', clientSecret: 'salvo' });
    expect(config.complete('gitlab', { clientId: 'id', url: '' })).toEqual({
      clientId: 'id',
      clientSecret: 'salvo',
    });
    const moved = config.complete('gitlab', { clientId: 'id', url: 'https://outro.com' });
    expect(configProblems('gitlab', moved)).toEqual(['clientSecret']);
    expect(configProblems('gitlab', { ...moved, clientSecret: 's', url: 'outro.com' })).toEqual([
      'url',
    ]);
  });
});

describe.skipIf(!hasDatabase)('integrações e email pelo /admin (integração)', () => {
  let t: TestApp;
  let root: Awaited<ReturnType<TestApp['signUp']>>;
  let workspaceId: string;
  const sent: { values: ConfigValues; mail: Mail }[] = [];
  let smtpError: unknown = null;

  const put = (group: string, values: ConfigValues, cookie = root.cookie) =>
    t.request('PUT', `/api/admin/config/${group}`, { cookie, body: { values } });
  const list = async () =>
    (await (
      await t.request('GET', '/api/admin/config', { cookie: root.cookie })
    ).json()) as ConfigGroupView[];
  const view = async (group: string) => (await list()).find((item) => item.group === group)!;
  const available = async () => {
    const response = await t.request('GET', `/api/workspaces/${workspaceId}/integrations`, {
      cookie: root.cookie,
    });
    const items = (await response.json()) as IntegrationStatus[];
    return items.filter((item) => item.available).map((item) => item.provider);
  };

  beforeAll(async () => {
    const email = uniqueEmail('root');
    t = await createTestApp({ isolated: true, adminEmails: [email] });
    root = await t.signUp('Dona Raiz', email);
    const workspace = await t.request('POST', '/api/auth/organization/create', {
      cookie: root.cookie,
      body: { name: 'W', slug: 'config-w' },
    });
    workspaceId = ((await workspace.json()) as { id: string }).id;
    t.app.get(ConfigService).mailer = (values) => ({
      async send(mail) {
        if (smtpError) throw smtpError;
        sent.push({ values, mail });
      },
    });
  }, 60_000);
  afterAll(() => t?.close());

  it('salvar liga a integração na hora, sem devolver o segredo em lugar nenhum', async () => {
    expect(await available()).toEqual([]);
    const saved = await put('jira', { clientId: 'jira-id', clientSecret: 'jira-segredo' });
    expect(saved.status).toBe(200);
    expect(await saved.json()).toMatchObject({
      source: 'admin',
      values: { clientId: 'jira-id' },
      secrets: ['clientSecret'],
      callbackUrl: 'http://localhost/api/integrations/jira/callback',
    });
    expect(await available()).toEqual(['jira']);

    const everywhere = [
      JSON.stringify(await list()),
      JSON.stringify(await t.db.select().from(schema.instanceSetting)),
      JSON.stringify(await t.db.select().from(schema.instanceEvent)),
    ].join('\n');
    expect(everywhere).not.toContain('jira-segredo');
    // O id também fica cifrado no banco: a linha inteira é um bloco só.
    expect(JSON.stringify(await t.db.select().from(schema.instanceSetting))).not.toContain(
      'jira-id',
    );
  });

  it('segredo vazio mantém o salvo; falta de campo e chave inválida são recusadas', async () => {
    expect((await put('jira', { clientId: 'outro-id', clientSecret: '' })).status).toBe(200);
    expect(await view('jira')).toMatchObject({
      values: { clientId: 'outro-id' },
      secrets: ['clientSecret'],
    });
    const missing = await put('bitbucket', { clientId: 'x' });
    expect(missing.status).toBe(400);
    expect(JSON.stringify(await missing.json())).toContain('clientSecret');

    const github = { appId: '1', slug: 's', clientId: 'c', clientSecret: 'cs' };
    expect((await put('github', { ...github, privateKey: 'não é chave' })).status).toBe(400);
    const { privateKey } = generateKeyPairSync('rsa', {
      modulusLength: 2048,
      privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
      publicKeyEncoding: { type: 'spki', format: 'pem' },
    });
    expect((await put('github', { ...github, privateKey })).status).toBe(200);
    expect(await available()).toEqual(['github', 'jira']);
    expect((await put('desconhecido', {})).status).toBe(404);
  });

  it('email só salva depois de entregar o teste, e fica pendente até reiniciar', async () => {
    const smtp = { host: 'smtp.x.com', port: '587', secure: 'false', user: 'u', from: 'a@x.com' };
    smtpError = Object.assign(new Error('senha secreta no erro'), { code: 'EAUTH' });
    const refused = await put('smtp', { ...smtp, password: 'smtp-segredo' });
    expect(refused.status).toBe(400);
    const message = JSON.stringify(await refused.json());
    expect(message).toContain('EAUTH');
    expect(message).not.toContain('senha secreta');
    expect((await view('smtp')).source).toBeNull();

    smtpError = null;
    expect((await put('smtp', { ...smtp, password: 'smtp-segredo' })).status).toBe(200);
    expect(sent.at(-1)).toMatchObject({
      mail: { to: root.email },
      values: { password: 'smtp-segredo' },
    });
    expect(await view('smtp')).toMatchObject({ source: 'admin', restartPending: true });

    // Mesmo servidor: a senha salva continua. Outro servidor: ela não vai junto.
    await put('smtp', { ...smtp, port: '465', secure: 'true' });
    expect(sent.at(-1)?.values['password']).toBe('smtp-segredo');
    await put('smtp', { ...smtp, host: 'smtp.outro.com' });
    expect(sent.at(-1)?.values['password']).toBeUndefined();
  });

  it('ao subir de novo, vale o que está salvo; com outro segredo, pede para preencher', async () => {
    const env = loadEnv({ ...base, BETTER_AUTH_SECRET: 'tramaki-test-secret-'.padEnd(64, '0') });
    const restarted = new InstanceConfig(t.db, env);
    await restarted.load();
    expect(restarted.effective()).toMatchObject({
      JIRA_CLIENT_ID: 'outro-id',
      SMTP_HOST: 'smtp.outro.com',
      SMTP_PORT: 587,
      SMTP_SECURE: false,
    });
    expect(restarted.views().every((item) => !item.restartPending)).toBe(true);

    const other = new InstanceConfig(t.db, loadEnv(base));
    await other.load();
    expect(other.views().find((item) => item.group === 'jira')).toMatchObject({
      source: 'admin',
      unreadable: true,
      values: {},
    });
    expect(other.clients.jira).toBeNull();
  });

  it('remover desliga, tudo fica na auditoria e só admin da instalação acessa', async () => {
    const removed = await t.request('DELETE', '/api/admin/config/jira', { cookie: root.cookie });
    expect(await removed.json()).toMatchObject({ source: null, secrets: [] });
    expect(await available()).toEqual(['github']);
    const events = (await (
      await t.request('GET', '/api/admin/events?q=jira', { cookie: root.cookie })
    ).json()) as AdminList<InstanceEvent>;
    expect(events.items.map((event) => [event.action, event.data])).toEqual([
      ['config.removed', {}],
      ['config.updated', { fields: ['clientId'] }],
      ['config.updated', { fields: ['clientId', 'clientSecret'] }],
    ]);
    const common = await t.signUp('Comum');
    expect((await t.request('GET', '/api/admin/config', { cookie: common.cookie })).status).toBe(
      403,
    );
    expect((await put('jira', { clientId: 'x', clientSecret: 'y' }, common.cookie)).status).toBe(
      403,
    );
  });
});
