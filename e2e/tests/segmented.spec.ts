import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { expect, test } from '@playwright/test';
import { signUp, stamp } from './helpers.ts';

const axeSource = readFileSync(
  createRequire(import.meta.url).resolve('axe-core/axe.min.js'),
  'utf8',
);

// Seletores segmentados (shy-segmented): tema, idioma, filtros e camadas são radiogroups da lib.
test.describe('seletor segmentado', () => {
  for (const [name, options] of [
    ['desktop', { viewport: { width: 1440, height: 900 } }],
    ['celular', { viewport: { width: 412, height: 815 }, hasTouch: true, isMobile: true }],
  ] as const) {
    test(`${name}: setas trocam a opção, sem rolagem lateral nem falha de acessibilidade`, async ({
      browser,
    }) => {
      const person = await signUp(browser, `Ana Seletor ${name}`);
      const slug = `seletor-${name}-${stamp}`;
      await person.api('/api/auth/organization/create', 'POST', { name: 'Seletor', slug });
      const context = await browser.newContext({
        ...options,
        storageState: await person.page.context().storageState(),
      });
      const page = await context.newPage();

      const check = async (shot: string) => {
        await page.waitForTimeout(400);
        if (process.env['SHOTS'])
          await page.screenshot({ path: `${process.env['SHOTS']}/${name}-${shot}.png` });
        const overflow = await page.evaluate(
          () => document.documentElement.scrollWidth - window.innerWidth,
        );
        expect(overflow, shot).toBe(0);
        await page.evaluate(axeSource);
        const violations = await page.evaluate(async () => {
          type Result = { violations: { id: string }[] };
          const { axe } = window as unknown as { axe: { run(root: string): Promise<Result> } };
          return (await axe.run('shy-segmented')).violations.map((item) => item.id);
        });
        expect(violations, shot).toEqual([]);
      };

      await page.goto('/settings');
      const theme = page.getByRole('main').getByRole('radiogroup', { name: 'Tema' });
      await theme.getByRole('radio', { name: 'Escuro' }).focus();
      await page.keyboard.press('ArrowLeft');
      await expect(theme.getByRole('radio', { name: 'Sistema' })).toBeChecked();
      await page.keyboard.press('ArrowRight');
      await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
      await check('settings');

      await page.goto(`/w/${slug}/search`);
      const layer = page.getByRole('radiogroup').last();
      await layer.locator('shy-segmented-item').last().click();
      await expect(page).toHaveURL(/stage=production/);
      await check('search');

      await page.goto(`/w/${slug}/activity`);
      await page.locator('shy-segmented-item').nth(1).click();
      await expect(page.getByRole('radio').nth(1)).toBeChecked();
      await check('activity');
      await context.close();
      await person.page.context().close();
    });
  }
});
