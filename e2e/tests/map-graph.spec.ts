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
    const drafts = await create('Rascunhos');
    // Com um título no texto, o card da lista mostra o assunto.
    await ana.api(`${W}/pages/${drafts.id}/revisions`, 'POST', {
      baseRevisionId: null,
      content: {
        type: 'doc',
        content: [
          { type: 'heading', attrs: { level: 2 }, content: [{ type: 'text', text: 'Ideias' }] },
        ],
      },
    });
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

  /** Centro do ponto de uma página no desenho (o link invisível fica em cima dele). */
  async function dot(page: Page, title: string): Promise<[number, number]> {
    const box = (await page
      .getByRole('link', { name: `Abrir ${title}`, exact: true })
      .boundingBox())!;
    return [box.x + box.width / 2, box.y + box.height / 2];
  }

  /** Nada para rolar, e todas as páginas dentro da área do grafo. */
  async function fits(page: Page): Promise<void> {
    const state = await page.evaluate(() => {
      const box = document.querySelector('app-map-graph .canvas')!.getBoundingClientRect();
      const dots = [...document.querySelectorAll('app-map-graph .hit')];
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

  test('lista: citações afastadas do resumo, menores e com o ícone na primeira linha', async ({
    browser,
  }) => {
    const context = await browser.newContext({
      storageState: await ana.page.context().storageState(),
    });
    const page = await context.newPage();
    await page.goto(`/w/${slug}/map`);
    await expect(page.locator('.search')).toBeVisible();
    if (process.env['SHOTS']) {
      await page.setViewportSize({ width: 1953, height: 900 });
      await page
        .locator('details')
        .first()
        .evaluate((d: HTMLDetailsElement) => (d.open = false));
      await page.screenshot({ path: `${process.env['SHOTS']}/map-list.png` });
    }
    expect(await violations(page, 'app-workspace-map')).toEqual([]);
    const card = page.locator('.card').filter({ hasText: 'Mapa do Conhecimento' }).first();
    await expect(card.locator('.link-line').first()).toBeVisible();
    if (process.env['SHOTS'])
      await card.screenshot({ path: `${process.env['SHOTS']}/map-card.png` });
    const layout = await card.evaluate((element) => {
      const box = (selector: string) => element.querySelector(selector)!.getBoundingClientRect();
      const line = element.querySelector('.link-line')!;
      const icon = line.querySelector('shy-icon svg')!.getBoundingClientRect();
      const first = line.querySelector('a')!.getClientRects()[0]!;
      return {
        gap: box('.meta').top - box('.summary').bottom,
        iconCenter: icon.top + icon.height / 2,
        lineCenter: first.top + first.height / 2,
        iconSize: icon.height,
        linkFont: parseFloat(getComputedStyle(line).fontSize),
        summaryFont: parseFloat(getComputedStyle(element.querySelector('.summary')!).fontSize),
      };
    });
    expect(layout.gap).toBeGreaterThan(8);
    expect(Math.abs(layout.iconCenter - layout.lineCenter)).toBeLessThan(3);
    // Com mouse, as citações têm uns dois terços do resumo.
    expect(layout.linkFont).toBeLessThan(layout.summaryFont * 0.8);
    // O desenho do ícone, e não só a caixa dele, tem o tamanho do texto.
    expect(layout.iconSize).toBeCloseTo(layout.linkFont, 0);
    const topic = page.locator('.topics li').filter({ hasText: 'Ideias' });
    await expect(topic).toBeVisible();
    expect(await topic.evaluate((el) => parseFloat(getComputedStyle(el).fontSize))).toBeCloseTo(
      layout.linkFont,
      1,
    );
    // No toque, os textos e o alternador ficam no tamanho da lib.
    const touch = await browser.newContext({
      viewport: { width: 412, height: 815 },
      hasTouch: true,
      isMobile: true,
      storageState: await ana.page.context().storageState(),
    });
    const small = await touch.newPage();
    await small.goto(`/w/${slug}/map`);
    await expect(small.locator('.link-line').first()).toBeVisible();
    if (process.env['SHOTS'])
      await small.screenshot({ path: `${process.env['SHOTS']}/map-list-phone.png` });
    expect(await violations(small, 'app-workspace-map')).toEqual([]);
    expect(
      await small.evaluate(() => document.documentElement.scrollWidth - window.innerWidth),
    ).toBeLessThanOrEqual(0);
    await touch.close();
    await context.close();
  });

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
    const drawing = page.getByRole('group', { name: /^Grafo com/ });
    const withChildren = await drawing.getAttribute('aria-label');
    await page.locator('shy-checkbox').click();
    await expect(children).not.toBeChecked();
    await expect(drawing).not.toHaveAccessibleName(withChildren!);
    await page.locator('shy-checkbox').click();
    await expect(drawing).toHaveAccessibleName(withChildren!);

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
    await expect(page.locator('app-map-graph .hit:not(.dim)')).toHaveCount(11);
    await page.waitForTimeout(400);
    if (process.env['SHOTS']) await page.screenshot({ path: `${process.env['SHOTS']}/topic.png` });

    // Primeiro toque mostra qual é a página; o segundo abre.
    await page.touchscreen.tap(...(await dot(page, 'Backend 5')));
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

  test('parado por padrão; ligar a animação vale para a pessoa e fica', async ({ browser }) => {
    const context = await browser.newContext({
      ...phone,
      storageState: await ana.page.context().storageState(),
    });
    const page = await context.newPage();
    // Conta quantas vezes o grafo é desenhado e o maior tempo travado.
    await page.addInitScript(() => {
      const stats = { ticks: 0, longest: 0, blocked: 0 };
      Object.assign(window, { stats });
      new PerformanceObserver((list) => {
        for (const { duration } of list.getEntries()) {
          stats.longest = Math.max(stats.longest, duration);
          stats.blocked += duration;
        }
      }).observe({ type: 'longtask' });
      // Cada desenho começa apagando o canvas.
      const clear = CanvasRenderingContext2D.prototype.clearRect;
      CanvasRenderingContext2D.prototype.clearRect = function (...args) {
        stats.ticks++;
        clear.apply(this, args);
      };
    });
    const cdp = await context.newCDPSession(page);
    const open = async () => {
      await page.goto(`/w/${slug}/map`);
      await expect(page.getByRole('radio', { name: 'Grafo' })).toBeVisible();
      await page.waitForTimeout(1_000);
      await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 });
      await page.evaluate(() =>
        Object.assign((window as unknown as { stats: object }).stats, {
          ticks: 0,
          longest: 0,
          blocked: 0,
        }),
      );
      const start = Date.now();
      await page.getByRole('radio', { name: 'Grafo' }).click();
      await expect(page.locator('app-map-graph .hits[aria-busy="false"]')).toBeVisible();
      const ready = Date.now() - start;
      await page.waitForTimeout(8_000);
      await cdp.send('Emulation.setCPUThrottlingRate', { rate: 1 });
      const stats = await page.evaluate(
        () => (window as unknown as { stats: { ticks: number } }).stats,
      );
      if (process.env['SHOTS']) console.log(JSON.stringify({ ready, ...stats }));
      return stats;
    };
    const toggle = page.getByRole('checkbox', { name: /^Animar o grafo/ });
    const panel = page.getByRole('button', { name: /^Cores por/ });

    const still = await open();
    expect(still.ticks).toBeLessThanOrEqual(12);
    await fits(page);
    await panel.click();
    await expect(toggle).not.toBeChecked();
    await page.getByText('Animar o grafo').click();
    await expect(toggle).toBeChecked();
    await page.waitForTimeout(400);
    if (process.env['SHOTS']) await page.screenshot({ path: `${process.env['SHOTS']}/motion.png` });
    expect(await violations(page, '.shy-overlay-container')).toEqual([]);

    const moving = await open();
    expect(moving.ticks).toBeGreaterThan(50);
    await panel.click();
    await expect(toggle).toBeChecked();
    // Desligar no meio do caminho termina o layout e para.
    await page.getByText('Animar o grafo').click();
    await expect(page.locator('app-map-graph .hits[aria-busy="false"]')).toBeVisible();
    await page.keyboard.press('Escape');
    expect((await open()).ticks).toBeLessThanOrEqual(12);
    await context.close();
  });

  test('sem animação, uma página nova entra sem o grafo sumir', async ({ browser }) => {
    const page = await openGraph(browser, phone);
    await page.evaluate(() => {
      const seen = { hidden: 0 };
      Object.assign(window, { seen });
      new MutationObserver(() => {
        if (document.querySelector('app-map-graph [aria-busy="true"]')) seen.hidden++;
      }).observe(document, { subtree: true, attributes: true, attributeFilter: ['aria-busy'] });
    });
    const [ws] = await ana.api<{ id: string; slug: string }[]>('/api/auth/organization/list');
    const [space] = await ana.api<{ id: string }[]>(`/api/workspaces/${ws!.id}/spaces`);
    const added = await ana.api<{ id: string }>(
      `/api/workspaces/${ws!.id}/spaces/${space!.id}/pages`,
      'POST',
      { title: 'Chegou agora' },
    );
    await expect(page.getByRole('link', { name: 'Abrir Chegou agora', exact: true })).toBeAttached({
      timeout: 15_000,
    });
    await page.waitForTimeout(2_000);
    await fits(page);
    expect(
      await page.evaluate(() => (window as unknown as { seen: { hidden: number } }).seen.hidden),
    ).toBe(0);
    await ana.api(`/api/workspaces/${ws!.id}/pages/${added.id}`, 'DELETE');
    await page.context().close();
  });

  test('sem animação, arrastar com o mouse move só aquela página', async ({ browser }) => {
    const page = await openGraph(browser, { viewport: { width: 1440, height: 900 } });
    const places = () =>
      page
        .locator('app-map-graph .hit')
        .evaluateAll((nodes) => nodes.map((node) => (node as HTMLElement).style.transform));
    const before = await places();
    const [x, y] = await dot(page, 'Backend 5');
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x + 60, y + 40, { steps: 5 });
    await page.mouse.up();
    await page.waitForTimeout(500);
    const after = await places();
    expect(after.filter((place, i) => place !== before[i])).toHaveLength(1);
    const [movedX] = await dot(page, 'Backend 5');
    expect(Math.abs(movedX - x - 60)).toBeLessThan(3);
    await expect(page).toHaveURL(/\/map$/);
    await page.context().close();
  });

  test('teclado: o foco destaca a página no desenho e o Enter abre', async ({ browser }) => {
    const page = await openGraph(browser, { viewport: { width: 1440, height: 900 } });
    const link = page.getByRole('link', { name: 'Abrir Backend 5', exact: true });
    await link.focus();
    // Ela e as vizinhas ficam acesas; o resto escurece.
    await expect(link).not.toHaveClass(/dim/);
    await expect(page.locator('app-map-graph .hit.dim').first()).toBeAttached();
    if (process.env['SHOTS']) {
      await page.waitForTimeout(300);
      await page.screenshot({ path: `${process.env['SHOTS']}/focus.png` });
    }
    await page.keyboard.press('Enter');
    await expect(page).toHaveURL(/\/p\//);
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
      await page.mouse.click(...(await dot(page, 'Frontend')));
      await expect(page).toHaveURL(/\/p\//);
      await page.context().close();
    });
});
