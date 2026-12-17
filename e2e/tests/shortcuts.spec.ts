import { expect, test } from '@playwright/test';
import { blockers } from './axe.ts';
import { addMember, signUp, stamp } from './helpers.ts';

// Favoritas, recentes e seguir (ADR 0040).
for (const [device, viewport] of [
  ['desktop', { width: 1366, height: 768 }],
  ['phone', { width: 390, height: 844 }],
] as const)
  test(`atalhos e seguir (${device})`, async ({ browser }) => {
    const ana = await signUp(browser, `Ana Atalho ${device}`, viewport);
    const leo = await signUp(browser, `Leo Atalho ${device}`, viewport);
    const slug = `atalhos-${device}-${stamp}`;
    const workspace = await ana.api<{ id: string }>('/api/auth/organization/create', 'POST', {
      name: `Atalhos ${stamp}`,
      slug,
    });
    await addMember(ana, leo, workspace.id, 'viewer');
    const base = `/api/workspaces/${workspace.id}`;
    const space = await ana.api<{ id: string }>(`${base}/spaces`, 'POST', { name: 'Guia' });
    const pages: string[] = [];
    for (const title of ['Deploy de producao', 'Plantao']) {
      const { id } = await ana.api<{ id: string }>(`${base}/spaces/${space.id}/pages`, 'POST', {
        title,
        templateId: 'runbook.pt-BR',
      });
      pages.push(id);
    }
    const { page } = leo;
    const shot = async (name: string) => {
      if (process.env['SHOTS'])
        await page.screenshot({ path: `${process.env['SHOTS']}/${name}-${device}.png` });
    };

    await page.goto(`/w/${slug}/p/${pages[1]}`);
    await expect(page.getByRole('button', { name: 'Favorita' })).toBeVisible();
    await page.goto(`/w/${slug}/p/${pages[0]}`);
    const favorite = page.getByRole('button', { name: 'Favorita' });
    await expect(favorite).toHaveAttribute('aria-pressed', 'false');
    await favorite.click();
    await page.getByRole('button', { name: 'Seguir página' }).click();
    await expect(page.getByText(/aviso a cada versão publicada/)).toBeVisible();
    await expect(favorite).toHaveAttribute('aria-pressed', 'true');
    await shot('marks');
    expect(await blockers(page)).toEqual([]);

    await page.goto(`/w/${slug}?space=${space.id}`);
    const shortcuts = page.locator('app-shortcut-list');
    await expect(shortcuts.getByRole('link', { name: /Deploy de producao/ })).toHaveCount(1);
    await shortcuts.getByText('Recentes').click();
    await expect(shortcuts.getByRole('link', { name: /Plantao/ })).toBeVisible();
    await shot('shortcuts');
    expect(await blockers(page)).toEqual([]);

    const request = await ana.api<{ id: string }>(
      `${base}/pages/${pages[0]}/promotions`,
      'POST',
      {},
    );
    await ana.api(`${base}/promotions/${request.id}/approve`, 'POST', {});
    await page.getByRole('button', { name: /^Notificações, / }).click({ timeout: 20_000 });
    const notice = page.getByText('"Deploy de producao", que você segue, tem versão nova');
    await expect(notice).toBeVisible();
    await page
      .getByRole('listitem')
      .filter({ has: notice })
      .getByRole('link', { name: 'Abrir' })
      .click();
    await expect(page).toHaveURL(/\/prod$/);
    await expect(page.getByRole('button', { name: 'Seguir página' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    await shot('marks-prod');
    expect(await blockers(page)).toEqual([]);
    await ana.page.context().close();
    await leo.page.context().close();
  });
