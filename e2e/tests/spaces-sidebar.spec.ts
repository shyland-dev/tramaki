import { expect, test } from '@playwright/test';
import { blockers } from './axe.ts';
import { signUp, stamp } from './helpers.ts';

// Coluna de spaces: a lista rola por dentro e a lixeira fica fixa no pé, acima do rodapé.
for (const [device, viewport] of [
  ['desktop', { width: 1366, height: 768 }],
  ['phone', { width: 390, height: 844 }],
] as const)
  test(`lixeira no pe da coluna de spaces (${device})`, async ({ browser }) => {
    const { page, api } = await signUp(browser, `Ana Coluna ${device}`, viewport);
    const slug = `coluna-${device}-${stamp}`;
    const workspace = await api<{ id: string }>('/api/auth/organization/create', 'POST', {
      name: `Coluna ${stamp}`,
      slug,
    });
    for (let i = 1; i <= 25; i++)
      await api(`/api/workspaces/${workspace.id}/spaces`, 'POST', {
        name: `Space ${String(i).padStart(2, '0')}`,
      });

    await page.goto(`/w/${slug}`);
    const trash = page.getByRole('link', { name: 'Lixeira' });
    await expect(trash).toBeVisible();
    const footer = (await page.locator('shy-app-shell > footer').boundingBox())!;
    const column = (await page.locator('nav.spaces').boundingBox())!;
    const before = (await trash.boundingBox())!;
    // Centralizada na coluna e, no desktop, à vista acima do rodapé.
    expect(Math.abs(before.x + before.width / 2 - (column.x + column.width / 2))).toBeLessThan(4);
    if (device === 'desktop') expect(before.y + before.height).toBeLessThanOrEqual(footer.y + 1);
    // Muitos spaces: só a lista rola.
    const scroll = page.locator('.spaces-scroll');
    expect(await scroll.evaluate((el) => el.scrollHeight > el.clientHeight)).toBe(true);
    if (device === 'desktop') {
      await scroll.evaluate((el) => el.scrollTo({ top: el.scrollHeight }));
      await expect(page.getByRole('button', { name: /Space 25/ }).first()).toBeInViewport();
      const after = (await trash.boundingBox())!;
      expect(after.y + after.height).toBeLessThanOrEqual(footer.y + 1);
    }
    if (process.env['SHOTS'])
      await page.screenshot({ path: `${process.env['SHOTS']}/spaces-${device}.png` });
    expect(await blockers(page)).toEqual([]);

    // Menu ⋯ do space, compacto.
    await scroll.evaluate((el) => el.scrollTo({ top: 0 }));
    await page.getByRole('button', { name: /Ações do space Space 01/ }).click();
    const menu = page.getByRole('menu');
    await expect(menu).toBeVisible();
    const item = (await menu.getByRole('menuitem').first().boundingBox())!;
    expect(item.height).toBeLessThan(40);
    if (process.env['SHOTS'])
      await page.screenshot({ path: `${process.env['SHOTS']}/spaces-menu-${device}.png` });
    expect(await blockers(page)).toEqual([]);
    await page.context().close();
  });
