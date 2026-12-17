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

// Comentário da publicação (texto puro): @ sugere pessoas e grupos, e o citado é avisado.
test('mencionar no comentário da publicação avisa a pessoa', async ({ browser }) => {
  const ana = await signUp(browser, 'Ana Comenta');
  const bia = await signUp(browser, 'Bia Comenta', { width: 390, height: 844 });
  const slug = `comenta-${stamp}`;
  const workspace = await ana.api<{ id: string }>('/api/auth/organization/create', 'POST', {
    name: `Comenta ${stamp}`,
    slug,
  });
  await addMember(ana, bia, workspace.id, 'editor');
  const base = `/api/workspaces/${workspace.id}`;
  const space = await ana.api<{ id: string }>(`${base}/spaces`, 'POST', { name: 'Guia' });
  const created = await ana.api<{ id: string }>(`${base}/spaces/${space.id}/pages`, 'POST', {
    title: 'Contrato',
  });
  await ana.api(`${base}/pages/${created.id}/revisions`, 'POST', {
    baseRevisionId: null,
    content: {
      type: 'doc',
      content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Oi' }] }],
    },
  });
  const request = await ana.api<{ id: string }>(
    `${base}/pages/${created.id}/promotions`,
    'POST',
    {},
  );

  await ana.page.goto(`/w/${slug}/publish/${request.id}`);
  const comment = ana.page.getByLabel(/Comentário/);
  await comment.click();
  await ana.page.keyboard.type('Boa, @rev');
  await expect(ana.page.getByRole('option', { name: /revisores/ })).toBeVisible();
  await ana.page.keyboard.press('Backspace');
  await ana.page.keyboard.press('Backspace');
  await ana.page.keyboard.press('Backspace');
  await ana.page.keyboard.type('bia');
  if (process.env['SHOTS'])
    await ana.page.screenshot({ path: `${process.env['SHOTS']}/comment-mention.png` });
  await ana.page.keyboard.press('Enter');
  await expect(comment).toHaveValue('Boa, @[Bia Comenta] ');
  await ana.page.getByRole('button', { name: 'Aprovar' }).click();
  await ana.page.getByRole('alertdialog').getByRole('button', { name: 'Aprovar' }).click();
  await expect(ana.page.locator('.tramaki-mention')).toHaveText('@Bia Comenta');

  await bia.page.getByRole('button', { name: /^Notificações, / }).click({ timeout: 20_000 });
  await expect(
    bia.page.getByText('Ana Comenta mencionou você na publicação de "Contrato".'),
  ).toBeVisible();
  await bia.page.context().close();
  await ana.page.context().close();
});
