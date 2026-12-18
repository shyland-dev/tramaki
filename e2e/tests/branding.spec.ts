import { expect, test } from '@playwright/test';
import { blockers } from './axe.ts';
import { adminEmail, signUp } from './helpers.ts';

const LOGO = Buffer.from(
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 32"><rect width="32" height="32" rx="6" fill="#e0457b"/><text x="40" y="23" font-family="sans-serif" font-size="18" fill="#fff">ACME</text></svg>',
);
const LOGO_LIGHT = Buffer.from(LOGO.toString().replace('fill="#fff"', 'fill="#222"'));
const ICON = Buffer.from(
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><rect width="64" height="64" rx="14" fill="#e0457b"/></svg>',
);

// White-label (ADR 0044): o admin troca nome, logo e ícone, e vale para todos na hora.
test('marca da instalacao', async ({ browser }, info) => {
  const root = await signUp(browser, 'Dona Marca', undefined, adminEmail('brand', info.retry));
  const { page } = root;
  const shot = async (target = page, name: string) => {
    if (process.env['SHOTS'])
      await target.screenshot({ path: `${process.env['SHOTS']}/brand-${name}.png` });
  };
  try {
    await page.goto('/admin/appearance');
    await page.getByLabel('Nome do produto').fill('Wiki ACME');
    const file = (title: string) =>
      page.locator('shy-card').filter({ hasText: title }).locator('input[type="file"]');
    await file('Logo')
      .first()
      .setInputFiles({ name: 'logo.svg', mimeType: 'image/svg+xml', buffer: LOGO });
    await file('Logo para o tema claro').setInputFiles({
      name: 'logo-claro.svg',
      mimeType: 'image/svg+xml',
      buffer: LOGO_LIGHT,
    });
    await file('Ícone').setInputFiles({
      name: 'icone.svg',
      mimeType: 'image/svg+xml',
      buffer: ICON,
    });
    await shot(page, 'admin');
    expect(await blockers(page)).toEqual([]);
    await page.getByRole('button', { name: 'Salvar' }).click();
    await expect(page.getByText('Marca salva.')).toBeVisible();

    // Na hora, sem recarregar: cabeçalho, aba, ícone e o crédito no rodapé.
    const header = page.locator('.header .brand img[data-logo-theme="dark"]');
    await expect(header).toHaveAttribute('alt', 'Wiki ACME');
    await expect(page).toHaveTitle(/Administração · Wiki ACME$/);
    await expect(page.locator('link[rel="icon"]')).toHaveAttribute(
      'href',
      /\/api\/branding\/icon\?v=/,
    );
    await expect(page.getByText('Feito com')).toBeVisible();
    await expect(page.getByRole('link', { name: /^Tramaki / })).toHaveAttribute(
      'href',
      /github\.com\/shyland-dev\/tramaki/,
    );

    // Outra pessoa, na tela de entrada, já vê a marca; os textos do app trocam o nome.
    const guest = await browser.newContext({ viewport: { width: 390, height: 844 } });
    const login = await guest.newPage();
    await login.goto('/login');
    await expect(login.locator('.hero .name')).toHaveText('Wiki ACME');
    await expect(login).toHaveTitle('Entrar · Wiki ACME');
    await shot(login, 'login-phone');
    const manifest = (await (
      await login.request.get('/api/branding/manifest.webmanifest')
    ).json()) as {
      name: string;
      icons: { src: string }[];
    };
    expect(manifest.name).toBe('Wiki ACME');
    expect(manifest.icons[0]!.src).toMatch(/^\/api\/branding\/icon\?v=/);
    await guest.close();

    // Tema claro: o logo do claro.
    await page.evaluate(() => document.documentElement.setAttribute('data-theme', 'light'));
    await expect(page.locator('.header .brand img[data-logo-theme="light"]')).toBeVisible();
    await expect(header).toBeHidden();
    await page.waitForTimeout(400);
    await shot(page, 'light');
    expect(await blockers(page)).toEqual([]);
  } finally {
    // A marca vale para a instalação inteira: volta ao padrão para os outros testes.
    await root.api('/api/admin/branding', 'PUT', {
      name: '',
      images: { logo: null, logoLight: null, icon: null },
    });
    await page.context().close();
  }
});
