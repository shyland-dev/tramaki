import { expect, test } from '@playwright/test';
import { addMember, signUp, stamp } from './helpers.ts';

// Menção com @ (ADR 0028): a lista abre ao digitar, e a pessoa é avisada quando a sessão fecha.
test('mencionar uma pessoa com @ avisa a pessoa', async ({ browser }) => {
  const ana = await signUp(browser, 'Ana Plantonista');
  const bia = await signUp(browser, 'Bia Citada');
  const slug = `mencao-${stamp}`;
  const workspace = await ana.api<{ id: string }>('/api/auth/organization/create', 'POST', {
    name: `Menção ${stamp}`,
    slug,
  });
  await addMember(ana, bia, workspace.id, 'editor');
  const base = `/api/workspaces/${workspace.id}`;
  const space = await ana.api<{ id: string }>(`${base}/spaces`, 'POST', { name: 'Guia' });
  const created = await ana.api<{ id: string }>(`${base}/spaces/${space.id}/pages`, 'POST', {
    title: 'Plantão',
  });

  await ana.page.goto(`/w/${slug}/p/${created.id}`);
  await expect(ana.page.getByText('Ao vivo')).toBeVisible();
  const editor = ana.page.locator('.ProseMirror');
  await editor.click();
  await ana.page.keyboard.type('Falar com');
  await ana.page.getByRole('button', { name: 'Mencionar uma pessoa (@)' }).click();
  await ana.page.keyboard.type('cit');
  await expect(ana.page.getByRole('option', { name: 'Bia Citada' })).toBeVisible();
  await ana.page.keyboard.press('Enter');
  await ana.page.keyboard.type('hoje.');
  await expect(editor.locator('.tramaki-mention')).toHaveText('@Bia Citada');
  await expect(editor).toContainText('Falar com @Bia Citada hoje.');

  // O collab grava o rascunho alguns segundos depois da última tecla; sair fecha a sessão.
  await ana.page.waitForTimeout(4_000);
  await ana.page.goto(`/w/${slug}`);
  await bia.page.getByRole('button', { name: /^Notificações, / }).click({ timeout: 20_000 });
  const notice = bia.page.getByText('Mencionaram você em "Plantão" (Ana Plantonista).');
  await expect(notice).toBeVisible();
  await bia.page
    .getByRole('listitem')
    .filter({ has: notice })
    .getByRole('link', { name: 'Abrir' })
    .click();
  await expect(bia.page.locator('.tramaki-mention')).toHaveText('@Bia Citada');

  await bia.page.context().close();
  await ana.page.context().close();
});
