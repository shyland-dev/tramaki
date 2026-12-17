import { expect, test } from '@playwright/test';
import { blockers } from './axe.ts';
import { signUp, stamp } from './helpers.ts';

// Lixeira (ADR 0034): desfazer na hora, restaurar depois e voltar o texto de uma revisão antiga.
for (const [device, viewport] of [
  ['desktop', { width: 1366, height: 768 }],
  ['phone', { width: 390, height: 844 }],
] as const)
  test(`lixeira e restaurar revisao (${device})`, async ({ browser }) => {
    const { page, api } = await signUp(browser, `Ana Lixeira ${device}`, viewport);
    const slug = `lixeira-${device}-${stamp}`;
    const workspace = await api<{ id: string }>('/api/auth/organization/create', 'POST', {
      name: `Lixeira ${stamp}`,
      slug,
    });
    const base = `/api/workspaces/${workspace.id}`;
    const space = await api<{ id: string }>(`${base}/spaces`, 'POST', { name: 'Guia' });
    const created = await api<{ id: string }>(`${base}/spaces/${space.id}/pages`, 'POST', {
      title: 'Plantão',
    });
    await api(`${base}/spaces/${space.id}/pages`, 'POST', {
      title: 'Escala',
      parentId: created.id,
    });
    const doc = (text: string) => ({
      type: 'doc',
      content: [{ type: 'paragraph', content: [{ type: 'text', text }] }],
    });
    const first = await api<{ id: string }>(`${base}/pages/${created.id}/revisions`, 'POST', {
      baseRevisionId: null,
      content: doc('Texto antigo'),
    });
    await api(`${base}/pages/${created.id}/revisions`, 'POST', {
      baseRevisionId: first.id,
      content: doc('Texto novo'),
    });

    await page.goto(`/w/${slug}`);
    const link = page.getByRole('link', { name: 'Plantão', exact: true });
    const remove = async () => {
      await page.getByRole('button', { name: 'Ações da página Plantão' }).click();
      await page.getByRole('menuitem', { name: 'Excluir página' }).click();
      await page.getByRole('alertdialog').getByRole('button', { name: 'Excluir' }).click();
      await expect(link).toHaveCount(0);
    };
    await remove();
    await page.getByRole('button', { name: 'Desfazer' }).click();
    await expect(link).toBeVisible();

    await remove();
    await page.getByRole('link', { name: 'Lixeira' }).click();
    await expect(page.getByText(/Página do space Guia · 2 páginas · exclusão em/)).toBeVisible();
    if (process.env['SHOTS'])
      await page.screenshot({ path: `${process.env['SHOTS']}/trash-${device}.png` });
    expect(await blockers(page)).toEqual([]);
    await page.getByRole('button', { name: 'Restaurar Plantão' }).click();
    await expect(page.getByText('A lixeira está vazia')).toBeVisible();

    await page.goto(`/w/${slug}/p/${created.id}/history`);
    await page.getByRole('button', { name: 'Restaurar no rascunho' }).last().click();
    if (process.env['SHOTS'])
      await page.screenshot({ path: `${process.env['SHOTS']}/restore-${device}.png` });
    await page.getByRole('alertdialog').getByRole('button', { name: 'Restaurar' }).click();
    const editor = page.locator('.ProseMirror');
    await expect(page.getByText('Texto da revisão #1 no rascunho')).toBeVisible();
    await expect(editor).toHaveText('Texto antigo');
    await expect(page).toHaveURL(`/w/${slug}/p/${created.id}`);
    await page.getByRole('button', { name: 'Desfazer (Ctrl+Z)' }).click();
    await expect(editor).toHaveText('Texto novo');
    await page.context().close();
  });
