import { chromium, expect, test } from '@playwright/test';
import { signUp, stamp } from './helpers.ts';

// A barra nativa reservava uma faixa vazia ao lado do header e do rodapé.
test('a barra de rolagem fica por cima do conteúdo, sem faixa vazia', async () => {
  // No modo headless o Playwright esconde a barra nativa: aqui ela precisa existir para a medida valer.
  const browser = await chromium.launch({ ignoreDefaultArgs: ['--hide-scrollbars'] });
  try {
    const { page, api } = await signUp(browser, 'Rita Rolagem', { width: 1280, height: 600 });
    for (let i = 0; i < 12; i++)
      await api('/api/auth/organization/create', 'POST', {
        name: `Rolagem ${i}`,
        slug: `rolagem-${i}-${stamp}`,
      });
    await page.reload();
    await expect(page.getByRole('link', { name: /Rolagem 11/ })).toBeVisible();
    const bar = page.locator('shy-scrollbar');
    await expect(bar).toBeVisible();
    const strip = () => page.evaluate(() => innerWidth - document.documentElement.clientWidth);
    expect(await strip()).toBe(0);
    const header = (await page.locator('shy-app-shell > .header').boundingBox())!;
    expect(header.width).toBe(1280);

    const thumb = (await bar.locator('.thumb').boundingBox())!;
    await page.mouse.move(thumb.x + thumb.width / 2, thumb.y + 10);
    await page.mouse.down();
    await page.mouse.move(thumb.x, 590, { steps: 4 });
    await page.mouse.up();
    const left = await page.evaluate(
      () => document.documentElement.scrollHeight - innerHeight - scrollY,
    );
    expect(left).toBeLessThan(2);
    if (process.env['SHOTS'])
      await page.screenshot({ path: `${process.env['SHOTS']}/scrollbar.png` });
  } finally {
    await browser.close();
  }
});
