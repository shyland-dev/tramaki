import { expect, test } from '@playwright/test';
import { blockers } from './axe.ts';
import { addMember, signUp, stamp } from './helpers.ts';

// Imagens e anexos (ADR 0033): botão, colar e arrastar; quem só lê abre a imagem no tamanho original.
for (const [device, viewport] of [
  ['desktop', { width: 1366, height: 768 }],
  ['phone', { width: 390, height: 844 }],
] as const)
  test(`imagem e arquivo na página (${device})`, async ({ browser }) => {
    const ana = await signUp(browser, `Ana Anexa ${device}`, viewport);
    const bia = await signUp(browser, `Bia Anexa ${device}`, viewport);
    const slug = `anexos-${device}-${stamp}`;
    const workspace = await ana.api<{ id: string }>('/api/auth/organization/create', 'POST', {
      name: `Anexos ${stamp}`,
      slug,
    });
    await addMember(ana, bia, workspace.id, 'viewer');
    const base = `/api/workspaces/${workspace.id}`;
    const space = await ana.api<{ id: string }>(`${base}/spaces`, 'POST', { name: 'Guia' });
    const created = await ana.api<{ id: string }>(`${base}/spaces/${space.id}/pages`, 'POST', {
      title: 'Telas',
    });

    const { page } = ana;
    await page.goto(`/w/${slug}/p/${created.id}`);
    await expect(page.getByText('Ao vivo')).toBeVisible();
    const editor = page.locator('.ProseMirror');
    await editor.click();
    await page.keyboard.type('Veja a tela:');

    // Imagem de verdade, maior que a coluna.
    const png = Buffer.from(
      await page.evaluate(() => {
        const canvas = document.createElement('canvas');
        canvas.width = 1600;
        canvas.height = 500;
        const context = canvas.getContext('2d')!;
        context.fillStyle = '#2a7d6f';
        context.fillRect(0, 0, 1600, 500);
        return canvas.toDataURL('image/png').split(',')[1]!;
      }),
      'base64',
    );
    const chooser = page.waitForEvent('filechooser');
    await page.getByRole('button', { name: 'Imagem ou arquivo' }).click();
    await (
      await chooser
    ).setFiles([
      { name: 'tela.png', mimeType: 'image/png', buffer: png },
      { name: 'contrato.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.4 teste') },
    ]);
    await expect(page.getByText('2 arquivos adicionados')).toBeVisible();
    const image = editor.locator('.tramaki-image img');
    await expect(image).toHaveJSProperty('naturalWidth', 1600);
    await expect(editor.locator('.tramaki-file')).toContainText('contrato.pdf');
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    );
    expect(overflow).toBeLessThanOrEqual(0);

    // Clique na edição seleciona, sem abrir outra aba; a descrição fica na imagem.
    await image.click();
    await page.getByRole('button', { name: 'Texto alternativo da imagem' }).click();
    await page.getByLabel('Descreva a imagem para quem não pode vê-la').fill('Tela de login');
    await page.getByRole('button', { name: 'Aplicar' }).click();
    await expect(editor.getByRole('img', { name: 'Tela de login' })).toBeVisible();
    expect(page.context().pages()).toHaveLength(1);

    // Colar um print e soltar um arquivo.
    const give = (type: 'paste' | 'drop') =>
      editor.evaluate(
        (dom, [type, data]) => {
          const bytes = Uint8Array.from(atob(data), (char) => char.charCodeAt(0));
          const transfer = new DataTransfer();
          transfer.items.add(new File([bytes], `${type}.png`, { type: 'image/png' }));
          const box = dom.getBoundingClientRect();
          dom.dispatchEvent(
            type === 'paste'
              ? new ClipboardEvent('paste', {
                  clipboardData: transfer,
                  bubbles: true,
                  cancelable: true,
                })
              : new DragEvent('drop', {
                  dataTransfer: transfer,
                  bubbles: true,
                  cancelable: true,
                  clientX: box.left + 40,
                  clientY: box.top + 40,
                }),
          );
        },
        [type, png.toString('base64')] as const,
      );
    await give('paste');
    await expect(editor.locator('.tramaki-image')).toHaveCount(2);
    await give('drop');
    await expect(editor.locator('.tramaki-image')).toHaveCount(3);

    if (process.env['SHOTS'])
      await page.screenshot({ path: `${process.env['SHOTS']}/attachments-${device}.png` });
    expect(await blockers(page)).toEqual([]);

    // Quem só lê vê o rascunho com a imagem e abre o arquivo.
    await page.waitForTimeout(4_000);
    await bia.page.goto(`/w/${slug}/p/${created.id}`);
    await expect(bia.page.getByRole('img', { name: 'Tela de login' })).toHaveJSProperty(
      'naturalWidth',
      1600,
    );
    const href = await bia.page.locator('.tramaki-file a').getAttribute('href');
    const file = await bia.page.request.get(href!);
    expect(file.headers()['content-disposition']).toContain('attachment');
    expect(await file.text()).toBe('%PDF-1.4 teste');

    await bia.page.context().close();
    await page.context().close();
  });
