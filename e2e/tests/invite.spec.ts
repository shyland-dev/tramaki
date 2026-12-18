import { expect, test } from '@playwright/test';
import { addMember, signUp, stamp } from './helpers.ts';

// Convite para quem ainda não tem conta: o link abre sem sessão, leva ao cadastro com o email
// preenchido e, depois do cadastro, aceita sozinho e abre o workspace.
test('convidado sem conta cria a conta pelo link e entra no workspace', async ({ browser }) => {
  const owner = await signUp(browser, 'Dona Convite');
  const slug = `convite-${stamp}`;
  const workspace = await owner.api<{ id: string }>('/api/auth/organization/create', 'POST', {
    name: `Convite ${stamp}`,
    slug,
  });
  const email = `bia-${stamp}@example.com`;
  const invitation = await owner.api<{ id: string }>(
    '/api/auth/organization/invite-member',
    'POST',
    {
      email,
      role: 'editor',
      organizationId: workspace.id,
    },
  );

  const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const page = await context.newPage();
  await page.goto(`/invite/${invitation.id}`);
  await expect(page.getByText(`Convite ${stamp}`)).toBeVisible();
  await page.getByRole('link', { name: 'Criar conta e aceitar' }).click();

  await expect(page.getByLabel('Email')).toHaveValue(email);
  await page.getByLabel('Nome').fill('Bia Souza');
  await page.getByLabel('Senha').fill('senha-segura-123');
  await page.getByRole('button', { name: 'Criar conta' }).click();

  await expect(page).toHaveURL(`/w/${slug}`);
  await expect(page.getByRole('heading', { name: `Convite ${stamp}` })).toBeVisible();

  await context.close();
  await owner.page.context().close();
});

// Quem já tem conta recebe o convite nas notificações, ao vivo e sem link nem email (ADR 0028).
test('quem já tem conta aceita o convite pela notificação', async ({ browser }) => {
  const owner = await signUp(browser, 'Dona Aviso');
  const guest = await signUp(browser, 'Caio Aviso', { width: 390, height: 844 });
  const slug = `aviso-${stamp}`;
  const workspace = await owner.api<{ id: string }>('/api/auth/organization/create', 'POST', {
    name: `Aviso ${stamp}`,
    slug,
  });
  await expect(guest.page.getByRole('button', { name: 'Notificações', exact: true })).toBeVisible();
  await owner.api('/api/auth/organization/invite-member', 'POST', {
    email: guest.email,
    role: 'editor',
    organizationId: workspace.id,
  });

  // A contagem chega pelo SSE, sem recarregar a página.
  await guest.page.getByRole('button', { name: 'Notificações, 1 não lida' }).click();
  await expect(
    guest.page.getByText(`Dona Aviso convidou você para o workspace Aviso ${stamp} como Editor.`),
  ).toBeVisible();
  // "Marcar todas como lidas" na mesma linha do filtro.
  const filter = await guest.page.locator('.toolbar shy-segmented').boundingBox();
  const markAll = await guest.page
    .getByRole('button', { name: 'Marcar lidas: todas as notificações' })
    .boundingBox();
  expect(
    Math.abs(filter!.y + filter!.height / 2 - (markAll!.y + markAll!.height / 2)),
  ).toBeLessThan(4);
  // No desktop, com o texto do botão, também.
  const size = guest.page.viewportSize()!;
  await guest.page.setViewportSize({ width: 1366, height: 768 });
  await expect(guest.page.getByText('Marcar lidas', { exact: true })).toBeVisible();
  const [wideFilter, wideMarkAll] = await Promise.all([
    guest.page.locator('.toolbar shy-segmented').boundingBox(),
    guest.page.getByRole('button', { name: 'Marcar lidas: todas as notificações' }).boundingBox(),
  ]);
  if (process.env['SHOTS'])
    await guest.page.screenshot({ path: `${process.env['SHOTS']}/notifications-desktop.png` });
  expect(
    Math.abs(wideFilter!.y + wideFilter!.height / 2 - (wideMarkAll!.y + wideMarkAll!.height / 2)),
  ).toBeLessThan(4);
  await guest.page.setViewportSize(size);
  // Abrir o painel não marca como lida; a pessoa marca, filtra e volta atrás.
  await expect(guest.page.locator('.item.unread')).toHaveCount(1);
  await guest.page.getByRole('button', { name: 'Marcar como lida' }).click();
  await expect(guest.page.locator('.item.unread')).toHaveCount(0);
  await guest.page.getByRole('radio', { name: 'Não lidas' }).click();
  await expect(guest.page.getByText('Nenhuma notificação por ler.')).toBeVisible();
  await guest.page.getByRole('radio', { name: 'Todas' }).click();
  await guest.page.getByRole('button', { name: 'Marcar como não lida' }).click();
  await expect(guest.page.locator('.item.unread')).toHaveCount(1);
  if (process.env['SHOTS'])
    await guest.page.screenshot({ path: `${process.env['SHOTS']}/notifications.png` });
  await guest.page.getByRole('button', { name: 'Aceitar' }).click();

  await expect(guest.page).toHaveURL(`/w/${slug}`);
  await expect(guest.page.getByRole('button', { name: 'Notificações', exact: true })).toBeVisible();
  await expect(guest.page.getByRole('heading', { name: `Aviso ${stamp}` })).toBeVisible();

  await guest.page.context().close();
  await owner.page.context().close();
});

// Space restrito (ADR 0025 e 0028): marcar a pessoa envia um convite; ela só vê o space ao aceitar.
test('convite para space restrito: pendente, aceito e visível', async ({ browser }) => {
  const owner = await signUp(browser, 'Dona Space');
  const guest = await signUp(browser, 'Duda Space');
  const slug = `space-${stamp}`;
  const workspace = await owner.api<{ id: string }>('/api/auth/organization/create', 'POST', {
    name: `Space ${stamp}`,
    slug,
  });
  await addMember(owner, guest, workspace.id, 'editor');
  await owner.api(`/api/workspaces/${workspace.id}/spaces`, 'POST', { name: 'Financeiro' });

  await owner.page.goto(`/w/${slug}`);
  await owner.page.getByRole('button', { name: 'Ações do space Financeiro' }).click();
  await owner.page.getByRole('menuitem', { name: 'Acesso ao space' }).click();
  const dialog = owner.page.getByRole('dialog', { name: 'Acesso ao space' });
  await dialog.getByText('Só as pessoas escolhidas veem este space').click();
  await dialog.getByText('Duda Space').click();
  await dialog.getByRole('button', { name: 'Salvar acesso' }).click();
  await expect(dialog).toBeHidden();
  await owner.page.getByRole('button', { name: 'Ações do space Financeiro' }).click();
  await owner.page.getByRole('menuitem', { name: 'Acesso ao space' }).click();
  await expect(dialog.getByText('Convite pendente')).toBeVisible();

  await guest.page.goto(`/w/${slug}`);
  await expect(guest.page.getByText('Financeiro')).toHaveCount(0);
  await guest.page.getByRole('button', { name: /^Notificações, / }).click();
  await expect(
    guest.page.getByText('Dona Space convidou você para o space Financeiro.'),
  ).toBeVisible();
  // O convite do workspace já foi aceito: só o do space tem os botões.
  await guest.page.getByRole('button', { name: 'Aceitar' }).click();
  // Com o painel já fechado, o nome só pode vir da tela do workspace.
  await expect(guest.page.getByText('convidou você para o space')).toHaveCount(0);
  await expect(guest.page.getByText('Financeiro').first()).toBeVisible();

  await guest.page.context().close();
  await owner.page.context().close();
});
