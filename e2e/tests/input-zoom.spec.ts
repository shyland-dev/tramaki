import { type Page, expect, test } from '@playwright/test';
import { adminEmail, signUp, stamp } from './helpers.ts';

// O Safari do iPhone dá zoom ao focar um campo com fonte menor que 16 px (#369). O Chromium não faz isso:
// aqui a prova é a fonte calculada de tudo o que abre o teclado ou a lista nativa.
const DEVICES = [
  { width: 320, height: 568, scale: 'md' },
  { width: 320, height: 568, scale: 'sm' },
  { width: 390, height: 844, scale: 'md' },
  { width: 390, height: 844, scale: 'sm' },
  { width: 568, height: 320, scale: 'md' },
  // Deitado, o iPhone continua informando a tela em pé.
  { width: 667, height: 375, scale: 'md', screen: { width: 375, height: 667 } },
  { width: 768, height: 1024, scale: 'md', tablet: true },
];
const FIELDS = [
  'input:not([type="checkbox"], [type="radio"], [type="file"], [type="color"], [type="hidden"])',
  'textarea',
  'select',
  '[contenteditable="true"]',
].join(', ');

const fontSizes = (page: Page) =>
  page.locator(FIELDS).evaluateAll((fields) =>
    fields
      .filter((field) => field.checkVisibility())
      .map((field) => ({
        field: `${field.tagName.toLowerCase()}.${field.className}#${field.id}`,
        size: parseFloat(getComputedStyle(field).fontSize),
      })),
  );

test('campos no celular nao dao zoom no iPhone', async ({ browser }, info) => {
  test.setTimeout(120_000);
  const ana = await signUp(browser, 'Ana Zoom', undefined, adminEmail('zoom', info.retry));
  const slug = `zoom-${stamp}-${info.retry}`;
  const ws = await ana.api<{ id: string }>('/api/auth/organization/create', 'POST', {
    name: 'Zoom',
    slug,
  });
  const base = `/api/workspaces/${ws.id}`;
  const space = await ana.api<{ id: string }>(`${base}/spaces`, 'POST', { name: 'Guia' });
  const doc = await ana.api<{ id: string }>(`${base}/spaces/${space.id}/pages`, 'POST', {
    title: 'Comandos',
  });
  await ana.api(`${base}/pages/${doc.id}/revisions`, 'POST', {
    baseRevisionId: null,
    content: {
      type: 'doc',
      content: [
        { type: 'paragraph', content: [{ type: 'text', text: 'Veja as portas abertas:' }] },
        { type: 'codeBlock', content: [{ type: 'text', text: 'ss -ltn' }] },
      ],
    },
  });
  const storageState = await ana.page.context().storageState();
  // Uma aba fica na página: sem ninguém nela, a sessão ao vivo fecha em 2 s, e o próximo aparelho que
  // entrasse bem nessa hora cairia no modo leitura.
  await ana.page.goto(`/w/${slug}/p/${doc.id}`);
  await expect(ana.page.locator('.tiptap[contenteditable="true"]')).toBeVisible();

  /** Rota e um campo que prova que a tela terminou de carregar. */
  const screens: [string, string][] = [
    [`/w/${slug}/p/${doc.id}`, '.tiptap[contenteditable="true"] .tramaki-code-language select'],
    [`/w/${slug}/search`, 'input'],
    [`/w/${slug}/members`, 'input[type="email"]'],
    ['/settings', 'input'],
    ['/admin/appearance', '#hex-bg'],
  ];

  for (const { scale, tablet, screen, ...viewport } of DEVICES) {
    const context = await browser.newContext({
      viewport,
      screen: screen ?? viewport,
      hasTouch: true,
      isMobile: true,
      storageState,
    });
    // Fonte escolhida em Configurações: a Pequena encolhe tudo, menos os campos.
    await context.addInitScript(
      (value) => localStorage.setItem('tramaki.font-scale', value),
      scale,
    );
    const page = await context.newPage();
    for (const [path, ready] of screens) {
      await page.goto(path);
      await expect(page.locator(ready).first()).toBeVisible();
      const where = `${path} em ${viewport.width}x${viewport.height}, fonte ${scale}`;
      const sizes = await fontSizes(page);
      expect(sizes.length, where).toBeGreaterThan(0);
      if (!tablet)
        expect(
          sizes.filter(({ size }) => size < 16),
          where,
        ).toEqual([]);
      // No tablet nada aumenta: a variável do celular não vale lá.
      else
        expect(
          await page.evaluate(() =>
            getComputedStyle(document.documentElement).getPropertyValue('--shy-input-font-size'),
          ),
        ).toBe('');
      expect(
        await page.evaluate(
          () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
        ),
        `rolagem lateral: ${where}`,
      ).toBeLessThanOrEqual(0);
      if (process.env['SHOTS'])
        await page.screenshot({
          path: `${process.env['SHOTS']}/zoom-${viewport.width}-${scale}-${screens.findIndex(([p]) => p === path)}.png`,
        });
    }
    await context.close();
  }
  await ana.page.context().close();
});
