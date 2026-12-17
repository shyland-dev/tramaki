import { expect, test, type Page } from '@playwright/test';
import { blockers } from './axe.ts';
import { signUp, stamp } from './helpers.ts';

const FLOW = `flowchart LR
  accTitle: Caminho de uma página
  A[Rascunho] --> B{Revisão}
  B -->|aprovada| C[Publicado]
  B -->|recusada| A
  C --> D[Git]
  C --> E[Avisos]`;
const SEQUENCE = `sequenceDiagram
  Ana->>Tramaki: pede a publicação
  Tramaki-->>Bia: avisa
  Bia->>Tramaki: aprova`;

// Diagramas Mermaid (ADR 0043): leitura, edição, erro, impressão e nada saindo para outro site.
for (const [device, viewport] of [
  ['desktop', { width: 1366, height: 768 }],
  ['phone', { width: 390, height: 844 }],
] as const)
  test(`diagramas mermaid (${device})`, async ({ browser }) => {
    const ana = await signUp(browser, `Ana Diagrama ${device}`, viewport);
    const { page } = ana;
    // O diagrama com imagem de fora: o navegador barra pela CSP, antes de sair.
    const outside: string[] = [];
    const local = (url: string) => /^(data|blob|about):|^https?:\/\/localhost:/.test(url);
    page.on('response', (response) => {
      if (!local(response.url())) outside.push(response.url());
    });
    page.on('requestfailed', (request) => {
      if (!local(request.url()))
        outside.push(`${request.url()} ${request.failure()?.errorText ?? ''}`);
    });
    const shot = async (name: string) => {
      if (process.env['SHOTS'])
        await page.screenshot({ path: `${process.env['SHOTS']}/mermaid-${name}-${device}.png` });
    };
    const slug = `mermaid-${device}-${stamp}`;
    const workspace = await ana.api<{ id: string }>('/api/auth/organization/create', 'POST', {
      name: `Mermaid ${stamp}`,
      slug,
    });
    const base = `/api/workspaces/${workspace.id}`;
    const space = await ana.api<{ id: string }>(`${base}/spaces`, 'POST', { name: 'Guia' });
    const { id } = await ana.api<{ id: string }>(`${base}/spaces/${space.id}/pages`, 'POST', {
      title: 'Como publicar',
    });
    const block = (text: string) => ({
      type: 'codeBlock',
      attrs: { language: 'mermaid' },
      content: [{ type: 'text', text }],
    });
    await ana.api(`${base}/pages/${id}/revisions`, 'POST', {
      baseRevisionId: null,
      content: {
        type: 'doc',
        content: [
          block(FLOW),
          block(SEQUENCE),
          block('flowchart LR\n  A[Sem fim'),
          block('flowchart LR\n  A@{ img: "https://example.com/rastro.png", w: 60, h: 60 }'),
        ],
      },
    });
    const request = await ana.api<{ id: string }>(`${base}/pages/${id}/promotions`, 'POST', {});
    await ana.api(`${base}/promotions/${request.id}/approve`, 'POST', {});

    await page.goto(`/w/${slug}/p/${id}/prod`);
    const blocks = page.locator('.tramaki-code-block');
    const visible = (index: number) => blocks.nth(index).locator('.tramaki-diagram img:visible');
    await expect(visible(0)).toBeVisible();
    await expect(visible(0)).toHaveAttribute('alt', 'Caminho de uma página');
    await expect(visible(1)).toBeVisible();
    const drawn = (index: number) =>
      visible(index).evaluate((image: HTMLImageElement) => image.naturalWidth);
    expect(await drawn(0)).toBeGreaterThan(100);
    await expect(blocks.nth(2)).toContainText('O diagrama tem um erro');
    await expect(blocks.nth(2).locator('pre')).toBeVisible();
    await shot('published');
    expect(await blockers(page)).toEqual([]);

    // Tema claro: troca o desenho sem desenhar de novo.
    await expect(visible(0)).toHaveAttribute('data-diagram-theme', 'dark');
    await page.evaluate(() => document.documentElement.setAttribute('data-theme', 'light'));
    await expect(visible(0)).toHaveAttribute('data-diagram-theme', 'light');
    // A cor dos botões muda com transição: a imagem sai depois dela.
    await page.waitForTimeout(500);
    await shot('light');
    await page.evaluate(() => document.documentElement.setAttribute('data-theme', 'dark'));

    await blocks.nth(0).getByRole('button', { name: 'Ver código' }).click();
    await expect(blocks.nth(0).locator('pre')).toContainText('Rascunho');
    await blocks.nth(0).getByRole('button', { name: 'Ver diagrama' }).click();
    if (device === 'phone') await zoom(page);

    // Na autoria vale o código, com as marcas de quem escreveu.
    await page.getByRole('button', { name: 'Autoria' }).click();
    await expect(page.locator('app-page-blame .tramaki-code-block pre').first()).toBeVisible();

    // Edição: código primeiro; o diagrama acompanha o texto.
    await page.goto(`/w/${slug}/p/${id}`);
    await expect(blocks.nth(0).locator('pre')).toBeVisible();
    await expect(blocks.nth(0).getByRole('combobox')).toHaveValue('mermaid');
    await blocks.nth(0).getByRole('button', { name: 'Ver diagrama' }).click();
    await expect(visible(0)).toBeVisible();
    await shot('editing');
    expect(await blockers(page)).toEqual([]);
    expect([...new Set(outside)]).toEqual(['https://example.com/rastro.png csp']);
    await page.context().close();
  });

/** No celular o desenho largo encolhe: ampliar mostra no tamanho original, com rolagem. */
async function zoom(page: Page): Promise<void> {
  const first = page.locator('.tramaki-code-block').first();
  const width = () =>
    first.locator('.tramaki-diagram img:visible').evaluate((image) => image.clientWidth);
  const before = await width();
  await first.getByRole('button', { name: 'Ampliar' }).click();
  expect(await width()).toBeGreaterThan(before);
  await first.getByRole('button', { name: 'Ajustar à página' }).click();
  expect(await width()).toBe(before);
}
