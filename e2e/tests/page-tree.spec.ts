import { expect, test } from '@playwright/test';
import { blockers } from './axe.ts';
import { signUp, stamp } from './helpers.ts';

// Árvore de páginas: recolher e expandir subpáginas, uma a uma ou todas, e lembrar no aparelho.
for (const [device, viewport] of [
  ['desktop', { width: 1366, height: 768 }],
  ['phone', { width: 390, height: 844 }],
] as const)
  test(`recolher e expandir subpaginas (${device})`, async ({ browser }) => {
    const { page, api } = await signUp(browser, `Ana Arvore ${device}`, viewport);
    const slug = `arvore-${device}-${stamp}`;
    const workspace = await api<{ id: string }>('/api/auth/organization/create', 'POST', {
      name: `Arvore ${stamp}`,
      slug,
    });
    const base = `/api/workspaces/${workspace.id}`;
    const space = await api<{ id: string }>(`${base}/spaces`, 'POST', { name: 'Mapa' });
    const create = (title: string, parentId?: string) =>
      api<{ id: string }>(`${base}/spaces/${space.id}/pages`, 'POST', { title, parentId });
    const map = await create('Conhecimento');
    const frontend = await create('Frontend', map.id);
    await create('Angular', frontend.id);
    await create('Solta');

    await page.goto(`/w/${slug}`);
    const angular = page.getByRole('link', { name: 'Angular', exact: true });
    const frontendLink = page.getByRole('link', { name: 'Frontend', exact: true });
    await expect(angular).toBeVisible();
    const toggle = page.getByRole('button', { name: 'Recolher as subpáginas de Frontend' });
    await expect(toggle).toHaveAttribute('aria-expanded', 'true');
    await toggle.click();
    await expect(angular).toBeHidden();
    const show = page.getByRole('button', { name: 'Mostrar as subpáginas de Frontend' });
    await expect(show).toHaveAttribute('aria-expanded', 'false');
    // Lembra no aparelho.
    await page.reload();
    await expect(frontendLink).toBeVisible();
    await expect(angular).toBeHidden();
    if (process.env['SHOTS'])
      await page.screenshot({ path: `${process.env['SHOTS']}/tree-${device}.png` });
    expect(await blockers(page)).toEqual([]);

    await page.getByRole('button', { name: 'Recolher tudo' }).click();
    await expect(frontendLink).toBeHidden();
    await expect(page.getByRole('link', { name: 'Solta', exact: true })).toBeVisible();
    await page.getByRole('button', { name: 'Expandir tudo' }).click();
    await expect(angular).toBeVisible();
    await expect(page.getByRole('button', { name: 'Expandir tudo' })).toBeDisabled();
    await page.context().close();
  });
