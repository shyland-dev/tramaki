import { expect, test } from '@playwright/test';
import { signUp, stamp } from './helpers.ts';

/** Celulares em pé e deitados. Deitado, o iPhone informa a tela em pé; o Android gira junto. */
const DEVICES = [
  { name: 'pe', viewport: { width: 390, height: 844 } },
  {
    name: 'iphone-pequeno',
    viewport: { width: 568, height: 320 },
    screen: { width: 320, height: 568 },
  },
  { name: 'iphone', viewport: { width: 667, height: 375 }, screen: { width: 375, height: 667 } },
  { name: 'android', viewport: { width: 844, height: 390 } },
];

test('titulo da pagina ocupa a largura toda no celular', async ({ browser }) => {
  const ana = await signUp(browser, 'Ana Titulo');
  const slug = `titulo-${stamp}`;
  const { id } = await ana.api<{ id: string }>('/api/auth/organization/create', 'POST', {
    name: 'Titulo',
    slug,
  });
  const base = `/api/workspaces/${id}`;
  const space = await ana.api<{ id: string }>(`${base}/spaces`, 'POST', { name: 'Guia' });
  const doc = await ana.api<{ id: string }>(`${base}/spaces/${space.id}/pages`, 'POST', {
    title: 'Comandos',
  });
  const storageState = await ana.page.context().storageState();
  // Uma aba fica na página: sem ninguém nela, a sessão ao vivo fecha em 2 s, e o próximo aparelho que
  // entrasse bem nessa hora cairia no modo leitura.
  await ana.page.goto(`/w/${slug}/p/${doc.id}`);
  await expect(ana.page.locator('.tiptap[contenteditable="true"]')).toBeVisible();

  for (const { name, viewport, screen } of DEVICES)
    for (const scale of ['md', 'xl']) {
      const context = await browser.newContext({
        viewport,
        screen: screen ?? viewport,
        hasTouch: true,
        isMobile: true,
        storageState,
      });
      await context.addInitScript((v) => localStorage.setItem('tramaki.font-scale', v), scale);
      const page = await context.newPage();
      await page.goto(`/w/${slug}/p/${doc.id}`);
      await page.locator('.tiptap[contenteditable="true"]').waitFor();
      const where = `${name} ${scale}`;
      if (process.env['SHOTS'])
        await page.screenshot({ path: `${process.env['SHOTS']}/title-${name}-${scale}.png` });
      const size = await page.evaluate(() => {
        const title = document.querySelector('.page-title')!;
        const width = (e: Element) => e.getBoundingClientRect().width;
        const top = (e: Element) => e.getBoundingClientRect().top;
        const bottom = (e: Element) => e.getBoundingClientRect().bottom;
        const buttons = [
          ...document.querySelectorAll('.editor-header > .tramaki-compact, .back a'),
        ];
        return {
          rows: Math.max(...buttons.map(top)) < Math.min(...buttons.map(bottom)) ? 1 : 2,
          share: width(document.querySelector('.heading')!) / width(title.closest('header')!),
          lines: Math.round(
            title.getBoundingClientRect().height / parseFloat(getComputedStyle(title).lineHeight),
          ),
          overflow: document.documentElement.scrollWidth - document.documentElement.clientWidth,
        };
      });
      expect(size.share, `largura do título: ${where}`).toBeGreaterThan(0.95);
      expect(size.lines, `linhas do título: ${where}`).toBe(1);
      if (scale === 'md' && viewport.width > 600)
        expect(size.rows, `linhas de botões: ${where}`).toBe(1);
      expect(size.overflow, `rolagem lateral: ${where}`).toBeLessThanOrEqual(0);
      await context.close();
    }
});
