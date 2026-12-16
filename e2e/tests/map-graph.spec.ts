import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import {
  expect,
  test,
  type Browser,
  type BrowserContextOptions,
  type Page,
} from '@playwright/test';
import { type Person, signUp, stamp } from './helpers.ts';

const axeSource = readFileSync(
  createRequire(import.meta.url).resolve('axe-core/axe.min.js'),
  'utf8',
);

// Grafo do Mapa por assunto: raiz → áreas → páginas, como numa base de conhecimento de verdade.
test.describe('grafo do mapa', () => {
  const slug = `grafo-${stamp}`;
  const areas = [
    'Frontend',
    'Backend',
    'Banco de Dados',
    'DevOps',
    'Redes',
    'Linux',
    'Homelab',
    'Segurança',
    'Arquitetura de Software',
    'Práticas de Engenharia',
  ];
  let ana: Person;

  test.beforeAll(async ({ browser }) => {
    ana = await signUp(browser, 'Ana Grafo');
    const ws = await ana.api<{ id: string }>('/api/auth/organization/create', 'POST', {
      name: 'Grafo',
      slug,
    });
    const W = `/api/workspaces/${ws.id}`;
    const space = await ana.api<{ id: string }>(`${W}/spaces`, 'POST', { name: 'Base' });
    const create = (title: string, parentId?: string) =>
      ana.api<{ id: string }>(`${W}/spaces/${space.id}/pages`, 'POST', { title, parentId });
    const root = await create('Mapa do Conhecimento');
    const link = (pageId: string) => ({ type: 'pageLink', attrs: { pageId, label: 'x' } });
    const save = (pageId: string, targets: string[]) =>
      ana.api(`${W}/pages/${pageId}/revisions`, 'POST', {
        baseRevisionId: null,
        content: { type: 'doc', content: [{ type: 'paragraph', content: targets.map(link) }] },
      });
    const everyLeaf: string[] = [];
    for (const area of areas) {
      const hub = await create(area, root.id);
      const leaves: string[] = [];
      for (let i = 1; i <= 10; i++) leaves.push((await create(`${area} ${i}`, hub.id)).id);
      await save(hub.id, [root.id, ...leaves]);
      for (const [i, leaf] of leaves.entries())
        await save(
          leaf,
          [leaves[i - 1], everyLeaf[(i * 7) % (everyLeaf.length || 1)]].filter((id) => !!id),
        );
      everyLeaf.push(...leaves);
    }
  });

  test.afterAll(async () => {
    await ana?.page.context().close();
  });

  async function openGraph(browser: Browser, options: BrowserContextOptions): Promise<Page> {
    const context = await browser.newContext({
      ...options,
      storageState: await ana.page.context().storageState(),
    });
    const page = await context.newPage();
    await page.goto(`/w/${slug}/map`);
    await page.getByRole('radio', { name: 'Grafo' }).click();
    await expect(page.getByRole('button', { name: /^Frontend/ })).toBeVisible();
    // O layout assenta em alguns segundos.
    await page.waitForTimeout(5_000);
    return page;
  }

  async function violations(page: Page): Promise<string[]> {
    await page.evaluate(axeSource);
    return page.evaluate(async () => {
      type Result = { violations: { id: string; impact: string }[] };
      const { axe } = window as unknown as { axe: { run(root: string): Promise<Result> } };
      const result = await axe.run('app-map-graph');
      return result.violations.map((item) => `${item.impact} ${item.id}`);
    });
  }

  const phone = { viewport: { width: 412, height: 815 }, hasTouch: true, isMobile: true };

  test('no celular o grafo cabe na tela sem rolar, com os assuntos na legenda', async ({
    browser,
  }) => {
    const page = await openGraph(browser, phone);
    const overflow = await page.evaluate(() => ({
      y: document.documentElement.scrollHeight - window.innerHeight,
      x: document.documentElement.scrollWidth - window.innerWidth,
    }));
    expect(overflow).toEqual({ x: 0, y: 0 });
    const legend = page.getByRole('list', { name: 'Assuntos (destacar no grafo)' });
    await expect(legend.getByRole('button')).toHaveCount(areas.length);
    const svg = (await page.locator('app-map-graph .canvas').boundingBox())!;
    expect(svg.height).toBeGreaterThan(815 * 0.5);
    // Todas as páginas dentro da área do grafo.
    const outside = await page.evaluate(() => {
      const box = document.querySelector('app-map-graph .canvas')!.getBoundingClientRect();
      return [...document.querySelectorAll('app-map-graph .dot')].filter((dot) => {
        const r = dot.getBoundingClientRect();
        return r.left < box.left || r.right > box.right || r.top < box.top || r.bottom > box.bottom;
      }).length;
    });
    expect(outside).toBe(0);
    if (process.env['SHOTS']) await page.screenshot({ path: `${process.env['SHOTS']}/phone.png` });

    expect(await violations(page)).toEqual([]);

    // O filtro de subpáginas é o checkbox da lib e tira as linhas tracejadas.
    const children = page.getByRole('checkbox', { name: 'Subpáginas (tracejado)' });
    await expect(children).toBeChecked();
    await page.locator('shy-checkbox').click();
    await expect(children).not.toBeChecked();
    await expect(page.locator('app-map-graph .link.parent')).toHaveCount(0);
    await page.locator('shy-checkbox').click();
    await expect(page.locator('app-map-graph .link.parent')).not.toHaveCount(0);

    // Legenda: destaca e aproxima um assunto.
    const backend = legend.getByRole('button', { name: /^Backend/ });
    await backend.click();
    await expect(backend).toHaveAttribute('aria-pressed', 'true');
    await expect(page.locator('app-map-graph .node:not(.dim)')).toHaveCount(11);
    await page.waitForTimeout(400);
    if (process.env['SHOTS']) await page.screenshot({ path: `${process.env['SHOTS']}/topic.png` });

    // Primeiro toque mostra qual é a página; o segundo abre.
    const dot = page.getByRole('link', { name: 'Abrir Backend 5', exact: true }).locator('.dot');
    const at = (await dot.boundingBox())!;
    const point = [at.x + at.width / 2, at.y + at.height / 2] as const;
    await page.touchscreen.tap(...point);
    await expect(page.locator('.picked')).toContainText('Backend 5');
    await expect(page).toHaveURL(/\/map$/);
    if (process.env['SHOTS']) await page.screenshot({ path: `${process.env['SHOTS']}/picked.png` });
    await page.getByRole('link', { name: 'Abrir página' }).click();
    await expect(page).toHaveURL(/\/p\//);
    await page.context().close();
  });

  test('tela cheia cobre a tela toda e fecha com Esc', async ({ browser }) => {
    const page = await openGraph(browser, phone);
    await page.getByRole('button', { name: 'Abrir em tela cheia' }).click();
    const dialog = page.getByRole('dialog', { name: 'Grafo' });
    expect(await dialog.boundingBox()).toEqual({ x: 0, y: 0, width: 412, height: 815 });
    await page.waitForTimeout(300);
    expect(await violations(page)).toEqual([]);
    if (process.env['SHOTS']) await page.screenshot({ path: `${process.env['SHOTS']}/full.png` });
    await page.keyboard.press('Escape');
    await expect(dialog).toBeHidden();
    await page.context().close();
  });

  for (const theme of ['dark', 'light'])
    test(`desktop, tema ${theme}: clique abre a página`, async ({ browser }) => {
      const page = await openGraph(browser, { viewport: { width: 1440, height: 900 } });
      if (theme === 'light') {
        await page.evaluate(() => localStorage.setItem('shy-theme', 'light'));
        await page.reload();
        await page.getByRole('radio', { name: 'Grafo' }).click();
        await page.waitForTimeout(5_000);
      }
      if (process.env['SHOTS']) {
        await page.locator('app-map-graph').scrollIntoViewIfNeeded();
        await page.screenshot({
          path: `${process.env['SHOTS']}/desktop-${theme}.png`,
          fullPage: true,
        });
      }
      expect(await violations(page)).toEqual([]);
      await page.getByRole('link', { name: 'Abrir Frontend', exact: true }).locator('.dot').click();
      await expect(page).toHaveURL(/\/p\//);
      await page.context().close();
    });
});
