import { type CDPSession, type Page, expect, test } from '@playwright/test';
import { type Person, signUp, stamp } from './helpers.ts';

// Teclado virtual do Android: com `interactive-widget=resizes-content` (#149) ele encolhe a altura do
// layout, mas a tela do aparelho continua a mesma. O layout do celular não pode virar o de desktop.
const screen = { width: 390, height: 844 };
/** Alturas que sobram com o teclado aberto: a comum e a de um teclado alto (mais larga que alta). */
const withKeyboard = [490, 360];

async function resize(cdp: CDPSession, height: number): Promise<void> {
  await cdp.send('Emulation.setDeviceMetricsOverride', {
    width: screen.width,
    height,
    deviceScaleFactor: 1,
    mobile: true,
    screenWidth: screen.width,
    screenHeight: screen.height,
  });
}

/** Abas em grade de quatro colunas = layout do celular; no desktop elas ficam em linha. */
const tabColumns = (page: Page) =>
  page
    .locator('.tabs')
    .first()
    .evaluate((el) => getComputedStyle(el).gridTemplateColumns.split(' ').length);

const overflow = (page: Page) =>
  page.evaluate(() => document.documentElement.scrollWidth - window.screen.width);

test.describe('teclado do celular', () => {
  let ana: Person;
  const slug = `teclado-${stamp}`;

  test.beforeAll(async ({ browser }) => {
    ana = await signUp(browser, 'Ana Teclado');
    const ws = await ana.api<{ id: string }>('/api/auth/organization/create', 'POST', {
      name: 'Teclado',
      slug,
    });
    const W = `/api/workspaces/${ws.id}`;
    const space = await ana.api<{ id: string }>(`${W}/spaces`, 'POST', { name: 'Guia' });
    const page = await ana.api<{ id: string }>(`${W}/spaces/${space.id}/pages`, 'POST', {
      title: 'Requisitos',
    });
    await ana.api(`${W}/pages/${page.id}/revisions`, 'POST', {
      baseRevisionId: null,
      content: {
        type: 'doc',
        content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Node 24.' }] }],
      },
    });
    const request = await ana.api<{ id: string }>(`${W}/pages/${page.id}/promotions`, 'POST', {
      message: 'Primeira versão',
    });
    await ana.api(`${W}/promotions/${request.id}/approve`, 'POST', {});
  });

  test.afterAll(async () => {
    await ana?.page.context().close();
  });

  test('abrir o teclado mantém o layout do celular e o diálogo na tela', async ({ browser }) => {
    const context = await browser.newContext({
      viewport: screen,
      screen,
      hasTouch: true,
      isMobile: true,
      storageState: await ana.page.context().storageState(),
    });
    const page = await context.newPage();
    const cdp = await context.newCDPSession(page);
    await page.goto(`/w/${slug}`);
    await page.getByRole('button', { name: 'Ações da página Requisitos' }).click();
    await page.getByRole('menuitem', { name: 'Excluir página' }).click();
    const dialog = page.getByRole('dialog', { name: /Excluir página publicada/ });
    await dialog.getByLabel(/digite o título da página/).click();
    expect(await tabColumns(page)).toBe(4);

    for (const height of withKeyboard) {
      await resize(cdp, height);
      await expect
        .poll(() => page.evaluate(() => document.documentElement.clientHeight))
        .toBe(height);
      expect(await tabColumns(page)).toBe(4);
      expect(await overflow(page)).toBeLessThanOrEqual(0);
      const box = (await dialog.boundingBox())!;
      expect(box.x).toBeGreaterThanOrEqual(0);
      expect(box.x + box.width).toBeLessThanOrEqual(screen.width);
      expect(box.y).toBeGreaterThanOrEqual(0);
      expect(box.y + box.height).toBeLessThanOrEqual(height);
    }
    await context.close();
  });
});
