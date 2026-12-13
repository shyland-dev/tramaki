import { expect, test } from '@playwright/test';
import { signUp, stamp } from './helpers.ts';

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
