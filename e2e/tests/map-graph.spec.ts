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
    // Página solta ao lado da raiz: não pode juntar todo o resto numa cor só.
    await create('Rascunhos');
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

  async function violations(page: Page, root = 'app-map-graph'): Promise<string[]> {
    await page.evaluate(axeSource);
    return page.evaluate(async (root) => {
      type Result = { violations: { id: string; impact: string }[] };
      const { axe } = window as unknown as { axe: { run(root: string): Promise<Result> } };
      const result = await axe.run(root);
      return result.violations.map((item) => `${item.impact} ${item.id}`);
    }, root);
  }

  /** Nada para rolar, e todas as páginas dentro da área do grafo. */
  async function fits(page: Page): Promise<void> {
    const state = await page.evaluate(() => {
      const box = document.querySelector('app-map-graph .canvas')!.getBoundingClientRect();
      const dots = [...document.querySelectorAll('app-map-graph .dot')];
      return {
        y: document.documentElement.scrollHeight - window.innerHeight,
        x: document.documentElement.scrollWidth - window.innerWidth,
        outside: dots.filter((dot) => {
          const r = dot.getBoundingClientRect();
          return (
            r.left < box.left || r.right > box.right || r.top < box.top || r.bottom > box.bottom
          );
        }).length,
      };
    });
    expect(state).toEqual({ x: 0, y: 0, outside: 0 });
  }

  const phone = { viewport: { width: 412, height: 815 }, hasTouch: true, isMobile: true };

  test('no celular o grafo cabe na tela sem rolar, com os assuntos na legenda', async ({
    browser,
  }) => {
    const page = await openGraph(browser, phone);
    await fits(page);
    const legend = page.getByRole('list', { name: 'Assuntos (destacar no grafo)' });
    await expect(legend.getByRole('button')).toHaveCount(areas.length + 1);
    const svg = (await page.locator('app-map-graph .canvas').boundingBox())!;
    expect(svg.height).toBeGreaterThan(815 * 0.5);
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

    // O painel das cores cabe na tela do celular.
    await page.getByRole('button', { name: /^Cores por/ }).click();
    await page.waitForTimeout(400);
    if (process.env['SHOTS'])
      await page.screenshot({ path: `${process.env['SHOTS']}/phone-colors.png` });
    await expect(page.locator('.colors-panel')).toBeInViewport({ ratio: 1 });
    await page.keyboard.press('Escape');
    await expect(page.locator('.colors-panel')).toBeHidden();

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

  for (const [width, height] of [
    [360, 640],
    [815, 412],
    [768, 1024],
    [1024, 768],
    [1280, 720],
    [1366, 650],
    [1920, 950],
    [2000, 727],
    [2560, 1080],
    [3840, 2160],
  ] as const)
    test(`${width}×${height}: o grafo cabe sem rolar a página`, async ({ browser }) => {
      const touch = Math.min(width, height) < 500 ? { hasTouch: true, isMobile: true } : {};
      const page = await openGraph(browser, { viewport: { width, height }, ...touch });
      if (process.env['SHOTS'])
        await page.screenshot({ path: `${process.env['SHOTS']}/${width}x${height}.png` });
      await fits(page);
      const canvas = (await page.locator('app-map-graph .canvas').boundingBox())!;
      expect(canvas.height).toBeGreaterThan(height * 0.4);
      await page.context().close();
    });

  test('as cores podem seguir o assunto, as ligações ou o space, e a escolha fica', async ({
    browser,
  }) => {
    const page = await openGraph(browser, { viewport: { width: 1440, height: 900 } });
    const legend = page.getByRole('list', { name: 'Assuntos (destacar no grafo)' });
    await page.getByRole('button', { name: /^Cores por/ }).click();
    await expect(page.getByRole('radio', { name: /^Assunto/ })).toBeChecked();
    // O painel entra com animação.
    await page.waitForTimeout(400);
    if (process.env['SHOTS']) await page.screenshot({ path: `${process.env['SHOTS']}/colors.png` });
    expect(await violations(page, '.shy-overlay-container')).toEqual([]);
    await expect(page.locator('.colors-panel')).toBeInViewport({ ratio: 1 });
    await page.getByText('Cada cor é um space do workspace.').click();
    await expect(legend.getByRole('button')).toHaveCount(1);
    await expect(legend.getByRole('button', { name: /^Base/ })).toBeVisible();
    await page.keyboard.press('Escape');
    await page.reload();
    await page.getByRole('radio', { name: 'Grafo' }).click();
    await expect(page.getByRole('button', { name: 'Cores por: Space' })).toBeVisible();
    await page.context().close();
  });

  test('menu da conta: configurações e sair num alvo só, sem falha de acessibilidade', async ({
    browser,
  }) => {
    const page = await openGraph(browser, { viewport: { width: 1440, height: 900 } });
    const account = page.getByRole('button', { name: /Ana Grafo/ });
    await account.focus();
    await page.keyboard.press('Enter');
    await expect(page.getByRole('menuitem', { name: 'Configurações' })).toBeFocused();
    await page.waitForTimeout(400);
    if (process.env['SHOTS'])
      await page.screenshot({ path: `${process.env['SHOTS']}/account.png` });
    expect(await violations(page, '.shy-overlay-container')).toEqual([]);
    await page.keyboard.press('Escape');
    await expect(account).toBeFocused();
    await account.click();
    await page.getByRole('menuitem', { name: 'Configurações' }).click();
    await expect(page).toHaveURL(/\/settings$/);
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
