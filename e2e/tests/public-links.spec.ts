import { expect, test } from '@playwright/test';
import { blockers } from './axe.ts';
import { signUp, stamp } from './helpers.ts';

const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
  'base64',
);

// Links públicos (ADR 0041): o admin permite, cria o link, alguém sem conta lê e o link é revogado.
for (const [device, viewport] of [
  ['desktop', { width: 1366, height: 768 }],
  ['phone', { width: 390, height: 844 }],
] as const)
  test(`links publicos (${device})`, async ({ browser }) => {
    const shot = async (page: import('@playwright/test').Page, name: string) => {
      if (process.env['SHOTS'])
        await page.screenshot({ path: `${process.env['SHOTS']}/public-${name}-${device}.png` });
    };
    const ana = await signUp(browser, `Ana Link ${device}`, viewport);
    const slug = `links-${device}-${stamp}`;
    const workspace = await ana.api<{ id: string }>('/api/auth/organization/create', 'POST', {
      name: `Links ${stamp}`,
      slug,
    });
    const base = `/api/workspaces/${workspace.id}`;
    const space = await ana.api<{ id: string }>(`${base}/spaces`, 'POST', { name: 'Guia' });
    const { id } = await ana.api<{ id: string }>(`${base}/spaces/${space.id}/pages`, 'POST', {
      title: 'Como instalar',
    });
    const upload = await ana.page.request.post(`${base}/pages/${id}/attachments?name=foto.png`, {
      headers: { 'content-type': 'application/octet-stream' },
      data: PNG,
    });
    const { id: attachmentId } = (await upload.json()) as { id: string };
    const text = (value: string) => ({ type: 'text', text: value });
    await ana.api(`${base}/pages/${id}/revisions`, 'POST', {
      baseRevisionId: null,
      content: {
        type: 'doc',
        content: [
          { type: 'heading', attrs: { level: 2 }, content: [text('Antes de começar')] },
          {
            type: 'paragraph',
            content: [
              text('Baixe o instalador e siga '),
              { type: 'pageLink', attrs: { pageId: id, label: 'Como instalar' } },
              text('.'),
            ],
          },
          { type: 'image', attrs: { attachmentId, alt: 'Tela', width: 1, height: 1 } },
        ],
      },
    });
    const request = await ana.api<{ id: string }>(`${base}/pages/${id}/promotions`, 'POST', {});
    await ana.api(`${base}/promotions/${request.id}/approve`, 'POST', {});

    // Desligado por padrão: a página publicada não oferece o link.
    await ana.page.goto(`/w/${slug}/p/${id}/prod`);
    await expect(ana.page.getByRole('heading', { name: 'Como instalar' })).toBeVisible();
    await expect(ana.page.getByRole('button', { name: 'Exportar' })).toBeVisible();
    await expect(ana.page.getByRole('button', { name: 'Link público' })).toHaveCount(0);

    await ana.page.goto(`/w/${slug}/members`);
    const allow = ana.page.getByRole('switch', { name: 'Permitir links públicos' });
    await ana.page.getByText('Permitir links públicos', { exact: true }).click();
    await expect(allow).toBeChecked();
    await expect(ana.page.getByText('Links públicos permitidos')).toBeVisible();

    await ana.page.goto(`/w/${slug}/p/${id}/prod`);
    await ana.page.getByRole('button', { name: 'Link público' }).click();
    const dialog = ana.page.getByRole('dialog', { name: 'Link público' });
    await dialog.getByRole('button', { name: 'Criar link' }).click();
    const field = dialog.getByRole('textbox', { name: 'Endereço da página' });
    await expect(field).toHaveValue(/\/s\/[\w-]{32}$/);
    await expect(dialog.getByRole('button', { name: 'Copiar link' })).toBeVisible();
    await shot(ana.page, 'dialog');
    expect(await blockers(ana.page)).toEqual([]);
    const url = await field.inputValue();

    // Outro navegador, sem conta.
    const guest = await (await browser.newContext({ viewport })).newPage();
    await guest.goto(url);
    await expect(guest.getByRole('heading', { level: 1, name: 'Como instalar' })).toBeVisible();
    await expect(guest).toHaveTitle(/Como instalar · Página compartilhada/);
    await expect(guest.locator('meta[name="robots"]')).toHaveAttribute('content', 'noindex');
    await expect(guest.getByText('Baixe o instalador e siga Como instalar.')).toBeVisible();
    await expect(guest.locator('.tramaki-page-link')).toHaveCount(0);
    const image = guest.getByRole('img', { name: 'Tela' });
    await expect
      .poll(() => image.evaluate((node: HTMLImageElement) => node.naturalWidth))
      .toBeGreaterThan(0);
    await shot(guest, 'page');
    expect(await blockers(guest)).toEqual([]);

    // O admin vê todos os links do workspace e revoga por ali.
    await ana.page.goto(`/w/${slug}/members`);
    const revoke = ana.page.getByRole('button', { name: 'Revogar o link de Como instalar' });
    await revoke.scrollIntoViewIfNeeded();
    await shot(ana.page, 'settings');
    await ana.page.evaluate(() => scrollTo(0, 0));
    expect(await blockers(ana.page)).toEqual([]);
    await revoke.click();
    const confirm = ana.page.getByRole('alertdialog');
    await confirm.getByRole('button', { name: 'Revogar' }).click();
    await expect(ana.page.getByText('Link revogado')).toBeVisible();
    await expect(revoke).toHaveCount(0);

    await guest.reload();
    await expect(guest.getByText('Este link não existe ou foi desativado.')).toBeVisible();
    await shot(guest, 'missing');
    expect(await blockers(guest)).toEqual([]);
    await guest.context().close();
    await ana.page.context().close();
  });
