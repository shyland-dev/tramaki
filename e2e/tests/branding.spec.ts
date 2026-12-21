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

    // Com a lista de cores rolando, o Salvar fica acima do rodapé, que aqui tem o crédito (#361).
    const save = page.getByRole('button', { name: 'Salvar' });
    for (const [device, viewport] of [
      ['desktop', { width: 1366, height: 768 }],
      ['phone', { width: 360, height: 780 }],
    ] as const) {
      await page.setViewportSize(viewport);
      for (const at of [0.5, 1]) {
        await page.evaluate(
          (ratio) => window.scrollTo(0, document.documentElement.scrollHeight * ratio),
          at,
        );
        await page.waitForTimeout(300);
        await shot(page, `save-${device}-${at}`);
        const button = (await save.boundingBox())!;
        const footer = (await page.locator('shy-app-shell > footer').boundingBox())!;
        expect(button.y + button.height, `${device} ${at}`).toBeLessThanOrEqual(footer.y);
        expect(button.y).toBeGreaterThan(0);
      }
    }
    // Com o aviso de versão nova, o rodapé quebra em duas linhas no celular: o botão sobe junto.
    const oneLine = (await page.locator('shy-app-shell > footer').boundingBox())!.height;
    await page.route('**/api/updates', (route) =>
      route.fulfill({
        json: {
          current: '0.1.0-rc.16',
          latest: { version: '0.1.0-rc.99', url: 'https://example.com', publishedAt: null },
        },
      }),
    );
    await page.reload();
    await expect(page.locator('app-footer .update')).toBeVisible();
    await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight / 2));
    await page.waitForTimeout(300);
    await shot(page, 'save-phone-two-lines');
    const tall = (await page.locator('shy-app-shell > footer').boundingBox())!;
    expect(tall.height).toBeGreaterThan(oneLine * 1.4);
    const raised = (await save.boundingBox())!;
    expect(raised.y + raised.height).toBeLessThanOrEqual(tall.y);
    await page.unroute('**/api/updates');
    await page.setViewportSize({ width: 1280, height: 720 });
    await page.evaluate(() => window.scrollTo(0, 0));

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

// Paleta (ADR 0044): prévia ao vivo no app todo, vale para todos ao salvar e já na abertura.
test('paleta da instalacao', async ({ browser }, info) => {
  const root = await signUp(browser, 'Dona Cor', undefined, adminEmail('palette', info.retry));
  const { page } = root;
  const css = (name: string) =>
    page.evaluate(
      (variable) => getComputedStyle(document.documentElement).getPropertyValue(variable).trim(),
      name,
    );
  try {
    await page.goto('/admin/appearance');
    await expect(page.getByRole('heading', { name: 'Cores' })).toBeVisible();
    const primary = await css('--shy-primary-500');

    // Cor-base principal: a escala inteira muda na hora, sem salvar.
    await page.locator('input[type="color"]').first().fill('#3355ff');
    await expect.poll(() => css('--shy-primary-500')).not.toBe(primary);
    expect(await css('--shy-primary-600')).not.toBe('');

    // Tema claro: o app passa para ele, e o fundo do claro troca pelo campo de texto.
    await page.locator('app-admin-palette').getByRole('radio', { name: 'Claro' }).click();
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
    // Espera o campo mostrar o fundo do tema claro antes de digitar, senão o redesenho apaga o texto.
    await expect(page.locator('#hex-bg')).toHaveValue('#f5faf8');
    await page.locator('#hex-bg').fill('#fafafa');
    await page.locator('#hex-bg').press('Enter');
    await expect.poll(() => css('--shy-color-bg')).toBe('#fafafa');
    // Cor inválida volta para a atual.
    await page.locator('#hex-text').fill('azul');
    await page.locator('#hex-text').press('Enter');
    await expect(page.locator('#hex-text')).not.toHaveValue('azul');
    expect(await blockers(page)).toEqual([]);
    if (process.env['SHOTS'])
      await page.screenshot({ path: `${process.env['SHOTS']}/brand-palette.png`, fullPage: true });

    await page.getByRole('button', { name: 'Salvar' }).click();
    await expect(page.getByText('Marca salva.')).toBeVisible();

    // Outra pessoa já abre com a paleta, antes do Angular (o index.html aplica a guardada).
    const guest = await browser.newContext();
    const login = await guest.newPage();
    await login.goto('/login');
    await expect
      .poll(() =>
        login.evaluate(() =>
          getComputedStyle(document.documentElement).getPropertyValue('--shy-primary-500').trim(),
        ),
      )
      .toBe(await css('--shy-primary-500'));
    await login.reload();
    expect(
      await login.evaluate(() => document.getElementById('tramaki-palette')?.textContent ?? ''),
    ).toContain('#fafafa');
    await guest.close();

    // Ao sair da tela, o tema volta ao de antes.
    await page.goto('/');
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  } finally {
    await root.api('/api/admin/branding', 'PUT', {
      name: '',
      palette: { scales: {}, dark: {}, light: {} },
    });
    await page.context().close();
  }
});
