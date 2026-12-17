import { expect, test } from '@playwright/test';
import { blockers } from './axe.ts';
import { addMember, signUp, stamp } from './helpers.ts';

// Responsável e prazo de revisão (ADR 0039). O vencimento em si é coberto nos testes do server.
for (const [device, viewport] of [
  ['desktop', { width: 1366, height: 768 }],
  ['phone', { width: 390, height: 844 }],
] as const)
  test(`responsavel e revisao (${device})`, async ({ browser }) => {
    const ana = await signUp(browser, `Ana Revisa ${device}`, viewport);
    const leo = await signUp(browser, `Leo Revisa ${device}`, viewport);
    const slug = `revisao-${device}-${stamp}`;
    const workspace = await ana.api<{ id: string }>('/api/auth/organization/create', 'POST', {
      name: `Revisao ${stamp}`,
      slug,
    });
    await addMember(ana, leo, workspace.id, 'viewer');
    const base = `/api/workspaces/${workspace.id}`;
    const space = await ana.api<{ id: string }>(`${base}/spaces`, 'POST', { name: 'Guia' });
    const { id } = await ana.api<{ id: string }>(`${base}/spaces/${space.id}/pages`, 'POST', {
      title: 'Plantao',
    });
    await leo.page.goto(`/w/${slug}/p/${id}`);
    await expect(leo.page.getByRole('heading', { name: 'Plantao' })).toBeVisible();
    await ana.page.goto(`/w/${slug}/p/${id}`);
    await ana.page.getByRole('button', { name: 'Mais ações da página' }).click();
    await ana.page.getByRole('menuitem', { name: 'Responsável e revisão' }).click();
    const dialog = ana.page.getByRole('dialog', { name: 'Responsável e revisão' });
    await expect(dialog.getByRole('combobox', { name: 'Revisar' })).toBeDisabled();
    const choose = async (field: string, option: string) => {
      await dialog.getByRole('combobox', { name: field }).click();
      await ana.page.getByRole('option', { name: option }).click();
      await expect(ana.page.getByRole('listbox')).toHaveCount(0);
    };
    await choose('Responsável', `Leo Revisa ${device}`);
    await choose('Revisar', 'A cada 3 meses');
    if (process.env['SHOTS'])
      await ana.page.screenshot({ path: `${process.env['SHOTS']}/review-dialog-${device}.png` });
    expect(await blockers(ana.page)).toEqual([]);
    await dialog.getByRole('button', { name: 'Salvar' }).click();
    await expect(dialog).toHaveCount(0);
    const line = /Revisar até .* · Responsável: Leo Revisa/;
    await expect(ana.page.getByText(line)).toBeVisible();
    // Quem está com a página aberta vê ao vivo.
    await expect(leo.page.getByText(line)).toBeVisible();

    // Vencida: a resposta do server é trocada, porque o prazo mais curto é de um mês.
    const overdue = {
      owner: null,
      months: 3,
      dueAt: '2026-01-10T12:00:00.000Z',
      overdue: true,
      reviewed: null,
    };
    await ana.page.route('**/review', (route) => route.fulfill({ json: { review: overdue } }));
    await ana.page.route('**/reviews/overdue', (route) => route.fulfill({ json: [id] }));
    await ana.page.reload();
    await expect(ana.page.getByText(/Revisão vencida em 10\/01\/2026/)).toBeVisible();
    if (process.env['SHOTS'])
      await ana.page.screenshot({ path: `${process.env['SHOTS']}/review-overdue-${device}.png` });
    expect(await blockers(ana.page)).toEqual([]);
    await ana.page.getByRole('button', { name: 'Marcar como revisada' }).click();
    await expect(ana.page.getByText('Revisão atualizada')).toBeVisible();

    await ana.page.goto(`/w/${slug}?space=${space.id}`);
    await expect(ana.page.locator('.review-due')).toContainText('Revisão vencida');
    if (process.env['SHOTS'])
      await ana.page.screenshot({ path: `${process.env['SHOTS']}/review-tree-${device}.png` });
    expect(await blockers(ana.page)).toEqual([]);
    await ana.page.context().close();
    await leo.page.context().close();
  });
