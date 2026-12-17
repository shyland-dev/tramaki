import { expect, test } from '@playwright/test';
import { blockers } from './axe.ts';
import { signUp, stamp } from './helpers.ts';

// Avisos externos (ADR 0042). A entrega é testada no server; aqui, a tela com a API de verdade. O teste
// de envio usa um endereço interno, que o server recusa sem sair da máquina.
test.use({ actionTimeout: 8_000 });

for (const [device, viewport] of [
  ['desktop', { width: 1366, height: 900 }],
  ['phone', { width: 390, height: 844 }],
] as const)
  test(`avisos externos (${device})`, async ({ browser }) => {
    const ana = await signUp(browser, `Ana Aviso ${device}`, viewport);
    const { page } = ana;
    const slug = `avisos-${device}-${stamp}`;
    await ana.api('/api/auth/organization/create', 'POST', { name: `Avisos ${stamp}`, slug });
    const shot = async (name: string) => {
      await page.waitForTimeout(400);
      if (process.env['SHOTS'])
        await page.screenshot({ path: `${process.env['SHOTS']}/webhook-${name}-${device}.png` });
    };
    await page.goto(`/w/${slug}/integrations`);
    await page.getByRole('button', { name: 'Adicionar aviso' }).click();
    const dialog = page.getByRole('dialog');
    const save = dialog.getByRole('button', { name: 'Salvar' });
    await expect(save).toBeDisabled();
    await dialog.getByLabel('Nome').fill('canal #wiki');

    // Endereço de outro serviço é recusado com o motivo.
    await dialog.getByLabel('Endereço do webhook').fill('https://example.com/aviso');
    await save.click();
    await expect(
      dialog.getByText('Este endereço não é de um webhook desse serviço.'),
    ).toBeVisible();

    await dialog.getByRole('combobox', { name: 'Serviço' }).click();
    await page.getByRole('option', { name: 'URL própria' }).click();
    await expect(page.getByRole('listbox')).toHaveCount(0);
    await dialog.getByLabel('Endereço do webhook').fill('https://127.0.0.1:9/aviso?chave=segredo');
    await dialog.locator('shy-checkbox', { hasText: 'Alguém pedir a publicação' }).click();
    await shot('form');
    expect(await blockers(page)).toEqual([]);
    await save.click();

    await expect(dialog.getByLabel('Chave da assinatura')).toHaveValue(/^whsec_/);
    await shot('secret');
    expect(await blockers(page)).toEqual([]);
    await dialog.getByRole('button', { name: 'Já guardei' }).click();
    const item = page.getByRole('article', { name: 'canal #wiki' });
    await expect(item).toContainText('Ainda não usado');
    await expect(item).toContainText('127.0.0.1:9 · publicações');
    await expect(page.getByText('segredo')).toHaveCount(0);

    await page.getByRole('button', { name: 'Testar o aviso canal #wiki' }).click();
    await expect(item).toContainText('O endereço é da rede interna');
    await item.scrollIntoViewIfNeeded();
    await shot('list');
    await page.evaluate(() => scrollTo(0, 0));
    expect(await blockers(page)).toEqual([]);

    await page.getByRole('button', { name: 'Editar o aviso canal #wiki' }).click();
    await dialog.getByLabel('Nome').fill('robo');
    await save.click();
    await expect(page.getByRole('article', { name: 'robo' })).toBeVisible();
    await page.getByRole('button', { name: 'Remover o aviso robo' }).click();
    await page.getByRole('alertdialog').getByRole('button', { name: 'Remover' }).click();
    await expect(page.getByRole('article', { name: 'robo' })).toHaveCount(0);
    await page.context().close();
  });
