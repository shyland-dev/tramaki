import { type Page, expect, test } from '@playwright/test';
import { blockers } from './axe.ts';
import { addMember, type Person, signUp, stamp } from './helpers.ts';

const shot = async (page: Page, name: string) => {
  if (process.env['SHOTS']) await page.screenshot({ path: `${process.env['SHOTS']}/${name}.png` });
};

/** Distância vertical entre o fim de um elemento e o começo do outro. */
async function gapBetween(page: Page, upper: string, lower: string): Promise<number> {
  const a = (await page.locator(upper).first().boundingBox())!;
  const b = (await page.locator(lower).first().boundingBox())!;
  return b.y - (a.y + a.height);
}

/** Valor em px da `--shy-responsive-unit` na tela atual (muda com o tamanho da janela). */
const unit = (page: Page) =>
  page.evaluate(() => {
    const probe = document.createElement('div');
    probe.style.inlineSize = 'calc(var(--shy-responsive-unit) * 100)';
    document.body.append(probe);
    const width = probe.getBoundingClientRect().width / 100;
    probe.remove();
    return width;
  });

// Ajustes de espaçamento do time de UI/UX na aba Publicado e no popup de aprovar (#346).
test.describe.serial('aba Publicado e popup de aprovar', () => {
  let ana: Person;
  let bia: Person;
  let slug: string;

  test.afterAll(async () => {
    await ana?.page.context().close();
    await bia?.page.context().close();
  });

  test('popup de aprovar com respiro entre texto e botões', async ({ browser }) => {
    ana = await signUp(browser, 'Ana Publi');
    const { page } = ana;
    slug = `publi-${stamp}`;
    await page.getByRole('button', { name: 'Criar workspace' }).click();
    await page.getByLabel('Nome').fill(`Publi ${stamp}`);
    await page.getByRole('button', { name: 'Criar', exact: true }).click();
    await expect(page).toHaveURL(`/w/${slug}`);
    const list = await ana.api<{ id: string; slug: string }[]>('/api/auth/organization/list');
    const workspace = list.find((item) => item.slug === slug)!;

    await page.getByRole('button', { name: 'Novo space', exact: true }).click();
    const spaceDialog = page.getByRole('dialog', { name: 'Novo space' });
    await spaceDialog.getByLabel('Nome', { exact: true }).fill('testando');
    await spaceDialog.getByRole('button', { name: 'Criar space' }).click();
    await page.getByRole('button', { name: 'Criar a primeira página' }).click();
    const pageDialog = page.getByRole('dialog', { name: 'Nova página' });
    await pageDialog.getByLabel('Título').fill('Mapa do Conhecimento');
    await pageDialog.getByRole('button', { name: 'Criar e abrir' }).click();
    await expect(page.getByText('Ao vivo')).toBeVisible();
    await page.locator('.ProseMirror').click();
    await page.keyboard.type('Primeira versão.');
    await page.waitForTimeout(4_000);
    await page.getByRole('button', { name: 'Enviar para aprovação' }).click();
    await page
      .getByRole('dialog', { name: 'Enviar para aprovação' })
      .getByRole('button', { name: 'Pedir aprovação' })
      .click();
    await expect(page.getByText(/aguardando aprovação/)).toBeVisible();

    bia = await signUp(browser, 'Bia Publi');
    await addMember(ana, bia, workspace.id, 'reviewer');
    await bia.page.goto(`/w/${slug}/publish`);
    await bia.page.getByRole('link', { name: /Mapa do Conhecimento/ }).click();
    await bia.page.getByRole('button', { name: 'Aprovar e publicar' }).click();
    const confirm = bia.page.getByRole('alertdialog', { name: 'Aprovar e publicar?' });
    await expect(confirm).toBeVisible();
    // Espera a animação de entrada do popup terminar antes de medir.
    await bia.page.waitForTimeout(600);
    await shot(bia.page, 'approve-dialog');

    // Título numa linha, texto com entrelinha folgada e os botões lado a lado, bem separados dele.
    const title = (await confirm.getByRole('heading').boundingBox())!;
    const titleLine = await confirm
      .getByRole('heading')
      .evaluate((el) => parseFloat(getComputedStyle(el).lineHeight));
    expect(title.height).toBeLessThan(titleLine * 1.5);
    const body = confirm.locator('.body');
    const lineHeight = await body.evaluate((el) => {
      const style = getComputedStyle(el);
      return parseFloat(style.lineHeight) / parseFloat(style.fontSize);
    });
    expect(lineHeight).toBeGreaterThanOrEqual(1.6);
    const back = (await confirm.getByRole('button', { name: 'Voltar' }).boundingBox())!;
    const approve = (await confirm
      .getByRole('button', { name: 'Aprovar e publicar' })
      .boundingBox())!;
    expect(Math.abs(back.y - approve.y)).toBeLessThan(2);
    expect(approve.x - (back.x + back.width)).toBeGreaterThan(12);
    const text = await body.evaluate((el) => {
      const range = document.createRange();
      range.selectNodeContents(el);
      return range.getBoundingClientRect().bottom;
    });
    expect(back.y - text).toBeGreaterThan(24);
    expect(await blockers(bia.page)).toEqual([]);

    await confirm.getByRole('button', { name: 'Aprovar e publicar' }).click();
    await expect(bia.page.getByText(/Publicado: a revisão #1 está publicada/)).toBeVisible();
  });

  for (const device of ['desktop', 'phone'] as const) {
    test(`aba Publicado mais espaçada (${device})`, async () => {
      const { page } = ana;
      await page.setViewportSize(
        device === 'phone' ? { width: 390, height: 844 } : { width: 1366, height: 768 },
      );
      await page.goto(`/w/${slug}/production`);
      await expect(page.getByRole('heading', { name: 'Publicado' })).toBeVisible();
      await expect(page.getByText('Mapa do Conhecimento')).toBeVisible();
      await shot(page, `published-${device}`);
      const u = await unit(page);

      // Título e subtítulo separados; o resumo à direita menor que o subtítulo.
      expect(await gapBetween(page, '.hero-title', '.hero-meta')).toBeGreaterThan(2 * u);
      const size = (selector: string) =>
        page
          .locator(selector)
          .first()
          .evaluate((el) => parseFloat(getComputedStyle(el).fontSize));
      expect(await size('.totals')).toBeLessThan(await size('.hero-meta'));
      expect(await size('.item-meta')).toBeLessThan(await size('.item-title'));

      // Blocos (faixa, filtro, space) e o título do space em relação à lista.
      const blocks = await gapBetween(page, '.hero', '#production-search');
      expect(blocks).toBeGreaterThan(8 * u);
      expect(await gapBetween(page, '#production-search', '.space')).toBeGreaterThan(8 * u);
      expect(await gapBetween(page, '.space-name', '.list')).toBeGreaterThan(3 * u);

      // Ícone e texto do item com respiro; título e revisão separados.
      const icon = (await page.locator('.item-icon').first().boundingBox())!;
      const textBox = (await page.locator('.item-text').first().boundingBox())!;
      expect(textBox.x - (icon.x + icon.width)).toBeGreaterThan(5 * u);
      expect(await gapBetween(page, '.item-title', '.item-meta')).toBeGreaterThan(0.5 * u);

      if (device === 'desktop') {
        // Ícones das abas menores que o texto delas.
        const tab = page.getByRole('link', { name: 'Publicado' });
        const icon = (await tab.locator('shy-icon').boundingBox())!;
        const label = await tab.evaluate((el) => parseFloat(getComputedStyle(el).fontSize));
        expect(icon.height).toBeLessThan(label * 0.9);

        // Resumo alinhado à direita da faixa.
        const hero = (await page.locator('.hero').boundingBox())!;
        const totals = page.locator('.totals span');
        for (const span of await totals.all()) {
          const box = (await span.boundingBox())!;
          expect(hero.x + hero.width - (box.x + box.width)).toBeLessThan(16 * u);
        }
      }
      expect(await blockers(page)).toEqual([]);
    });
  }
});
