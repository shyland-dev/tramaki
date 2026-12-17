import { expect, test } from '@playwright/test';
import { adminEmail, signUp, stamp } from './helpers.ts';

// Administração da instalação (ADR 0030): só o admin vê, e bloquear tira a pessoa na hora.
test('admin da instalação bloqueia e desbloqueia uma conta', async ({ browser }, info) => {
  const root = await signUp(browser, 'Dona Raiz', undefined, adminEmail('admin', info.retry));
  const person = await signUp(browser, 'Beto Comum', { width: 390, height: 844 });
  const workspace = await person.api<{ id: string }>('/api/auth/organization/create', 'POST', {
    name: `Do Beto ${stamp}`,
    slug: `do-beto-${stamp}`,
  });
  expect(workspace.id).toBeTruthy();

  // Quem não é admin não vê o link e volta ao início se digitar o endereço.
  await person.page.getByRole('button', { name: 'Abrir menu' }).click();
  await expect(person.page.getByRole('link', { name: 'Configurações' })).toBeVisible();
  await expect(person.page.getByRole('link', { name: 'Administração' })).toHaveCount(0);
  await person.page.goto('/admin');
  await expect(person.page).toHaveURL('/');

  await root.page.getByRole('button', { name: 'Conta de Dona Raiz' }).click();
  await root.page.getByRole('menuitem', { name: 'Administração' }).click();
  await expect(root.page).toHaveURL('/admin/users');
  await root.page.getByLabel('Buscar por nome ou email').fill(person.email);
  const row = root.page.getByRole('listitem').filter({ hasText: person.email });
  await expect(row).toContainText('1 workspace');

  await row.getByRole('button', { name: 'Ações de Beto Comum' }).click();
  await root.page.getByRole('menuitem', { name: 'Bloquear conta' }).click();
  await root.page.getByRole('alertdialog').getByRole('button', { name: 'Bloquear conta' }).click();
  await expect(row).toContainText('Bloqueada');

  await person.page.goto('/');
  await expect(person.page).toHaveURL(/\/login/);
  await person.page.getByLabel('Email').fill(person.email);
  await person.page.getByLabel('Senha').fill('senha-segura-123');
  await person.page.getByRole('button', { name: 'Entrar', exact: true }).click();
  await expect(person.page.getByText('Esta conta está bloqueada.')).toBeVisible();

  await row.getByRole('button', { name: 'Ações de Beto Comum' }).click();
  await root.page.getByRole('menuitem', { name: 'Desbloquear conta' }).click();
  await expect(row).not.toContainText('Bloqueada');
  await person.page.getByRole('button', { name: 'Entrar', exact: true }).click();
  await expect(person.page).toHaveURL('/');

  // Workspaces: dados da instalação, sem link para dentro.
  await root.page.getByRole('link', { name: 'Workspaces' }).click();
  await root.page.getByLabel('Buscar por nome ou endereço').fill(`do-beto-${stamp}`);
  const item = root.page.getByRole('listitem').filter({ hasText: `Do Beto ${stamp}` });
  await expect(item).toContainText('dono: Beto Comum');
  await expect(item.getByRole('link')).toHaveCount(0);

  if (process.env.SHOTS) {
    await root.page.screenshot({ path: `${process.env.SHOTS}/admin-ws.png` });
    await root.page.goto('/admin/users');
    await expect(root.page.getByRole('listitem').first()).toBeVisible();
    await root.page.screenshot({ path: `${process.env.SHOTS}/admin-users.png` });
    await root.page.setViewportSize({ width: 390, height: 844 });
    await root.page.screenshot({ path: `${process.env.SHOTS}/admin-users-m.png` });
  }
  await person.page.context().close();
  await root.page.context().close();
});

// Regras da instalação, estado do servidor e auditoria.
test('admin muda uma regra da instalação e ela aparece na auditoria', async ({ browser }, info) => {
  const root = await signUp(browser, 'Dona Regras', undefined, adminEmail('rules', info.retry));
  const person = await signUp(browser, 'Caio Regras');
  await root.page.goto('/admin/server');
  await expect(root.page.getByText('Busca semântica')).toBeVisible();
  await expect(root.page.getByRole('heading', { name: 'Backup automático' })).toBeVisible();
  if (process.env.SHOTS)
    await root.page.screenshot({ path: `${process.env.SHOTS}/admin-backup.png`, fullPage: true });
  const creation = root.page.getByRole('radiogroup', { name: 'Quem pode criar workspaces' });
  try {
    await creation.getByRole('radio', { name: 'Só admins' }).click();
    await expect(root.page.getByText('Regra salva')).toBeVisible();
    await person.page.reload();
    await expect(person.page.getByText('só admins criam workspaces')).toBeVisible();
    await expect(person.page.getByRole('button', { name: 'Criar workspace' })).toHaveCount(0);
  } finally {
    // O banco é o mesmo dos outros testes: a regra volta ao padrão mesmo se algo falhar.
    await root.api('/api/admin/settings', 'PATCH', { workspaceCreation: 'everyone' });
  }
  if (process.env.SHOTS) {
    await root.page.reload();
    await expect(root.page.getByText('Busca semântica')).toBeVisible();
    await root.page.screenshot({ path: `${process.env.SHOTS}/admin-server.png` });
    await root.page.setViewportSize({ width: 390, height: 844 });
    await root.page.screenshot({ path: `${process.env.SHOTS}/admin-server-m.png` });
  }
  await root.page.getByRole('link', { name: 'Auditoria' }).click();
  await root.page.getByLabel('Buscar por pessoa ou alvo').fill('Dona Regras');
  await expect(
    root.page.getByText('mudou "Quem pode criar workspaces" de "Todos" para "Só admins"').first(),
  ).toBeVisible();
  if (process.env.SHOTS)
    await root.page.screenshot({ path: `${process.env.SHOTS}/admin-audit-m.png` });

  // Cadastro só por convite: a tela avisa antes de a pessoa preencher.
  const context = await browser.newContext();
  const page = await context.newPage();
  await page.route('**/api/auth-config', async (route) => {
    const response = await route.fetch();
    await route.fulfill({ response, json: { ...(await response.json()), signup: 'invite' } });
  });
  await page.goto('/signup');
  await expect(page.getByText('Aqui o cadastro é só por convite.')).toBeVisible();
  await page.goto('/login?error=SIGNUP_INVITE_ONLY');
  await expect(page.getByText('O cadastro é só por convite.')).toBeVisible();
  await context.close();
  await person.page.context().close();
  await root.page.context().close();
});

// Credenciais pela tela: valem na hora para os workspaces e o segredo não volta.
test('admin configura o Jira pela tela e ele aparece no workspace', async ({ browser }, info) => {
  const root = await signUp(browser, 'Dona Config', undefined, adminEmail('config', info.retry));
  const slug = `config-${stamp}`;
  const workspace = await root.api<{ id: string }>('/api/auth/organization/create', 'POST', {
    name: 'Config',
    slug,
  });
  const jira = async () => {
    const items = await root.api<{ provider: string; available: boolean }[]>(
      `/api/workspaces/${workspace.id}/integrations`,
    );
    return items.find((item) => item.provider === 'jira')?.available;
  };
  try {
    await root.page.goto('/admin/integrations');
    const card = root.page.locator('app-admin-config-form').filter({ hasText: 'Atlassian' });
    await card.getByRole('button', { name: 'Configurar Jira' }).click();
    await expect(card.getByText('/api/integrations/jira/callback')).toBeVisible();
    await card.getByLabel('Client ID').fill('id-de-teste');
    await card.getByRole('button', { name: 'Salvar' }).click();
    await expect(card.getByText('Preencha ou corrija: Client secret.')).toBeVisible();
    await card.getByLabel('Client secret').fill('segredo-de-teste');
    await card.getByRole('button', { name: 'Salvar' }).click();
    await expect(card.getByText('Ligado', { exact: true })).toBeVisible();
    expect(await jira()).toBe(true);

    await card.getByRole('button', { name: 'Alterar Jira' }).click();
    await expect(card.getByLabel('Client ID')).toHaveValue('id-de-teste');
    await expect(card.getByLabel('Client secret')).toHaveValue('');
    if (process.env.SHOTS) {
      await root.page.screenshot({ path: `${process.env.SHOTS}/admin-config.png`, fullPage: true });
      await root.page.setViewportSize({ width: 390, height: 844 });
      await root.page.screenshot({ path: `${process.env.SHOTS}/admin-config-m.png` });
    }
    await card.getByRole('button', { name: 'Cancelar' }).click();
    await card.getByRole('button', { name: 'Remover Jira' }).click();
    await root.page
      .getByRole('alertdialog')
      .getByRole('button', { name: 'Remover', exact: true })
      .click();
    await expect(card.getByText('desligado', { exact: true })).toBeVisible();
    expect(await jira()).toBe(false);
  } finally {
    await root.api('/api/admin/config/jira', 'DELETE');
  }
  await root.page.context().close();
});
