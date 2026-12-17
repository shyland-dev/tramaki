import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { expect, test, type Page } from '@playwright/test';
import { addMember, signUp, stamp } from './helpers.ts';

const axeSource = readFileSync(
  createRequire(import.meta.url).resolve('axe-core/axe.min.js'),
  'utf8',
);

/** Violações sérias do axe e largura a mais na tela. */
async function problems(page: Page): Promise<string[]> {
  await page.evaluate(axeSource);
  return page.evaluate(async () => {
    // No meio de uma transição de cor (0,12 s) o contraste medido não é o que a pessoa vê.
    await new Promise(requestAnimationFrame);
    await Promise.allSettled(
      document
        .getAnimations()
        .filter((animation) => animation instanceof CSSTransition)
        .map((animation) => animation.finished),
    );
    const { axe } = window as unknown as {
      axe: {
        run(
          context: Document,
          options: object,
        ): Promise<{
          violations: { id: string; impact: string; nodes: { target: string[] }[] }[];
        }>;
      };
    };
    const { violations } = await axe.run(document, {
      runOnly: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'],
    });
    const root = document.documentElement;
    const found = violations
      .filter((v) => v.impact === 'serious' || v.impact === 'critical')
      .map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`);
    if (root.scrollWidth > root.clientWidth) found.push('conteúdo mais largo que a tela');
    return found;
  });
}

// Autoria (ADR 0029): duas pessoas na mesma sessão ao vivo; cada palavra fica com quem escreveu, no
// rascunho (acompanhando a edição) e na versão publicada.
test('autoria: quem editou cada palavra, no rascunho ao vivo e no publicado', async ({
  browser,
}) => {
  test.setTimeout(120_000);
  const ana = await signUp(browser, 'Ana Autora');
  const bia = await signUp(browser, 'Bia Revisora');
  const slug = `autoria-${stamp}`;
  const workspace = await ana.api<{ id: string }>('/api/auth/organization/create', 'POST', {
    name: `Autoria ${stamp}`,
    slug,
  });
  await addMember(ana, bia, workspace.id, 'editor');
  const base = `/api/workspaces/${workspace.id}`;
  const space = await ana.api<{ id: string }>(`${base}/spaces`, 'POST', { name: 'Guia' });
  const created = await ana.api<{ id: string }>(`${base}/spaces/${space.id}/pages`, 'POST', {
    title: 'Portas',
  });
  const p = (text: string) => ({ type: 'paragraph', content: [{ type: 'text', text }] });
  const cells = (...texts: string[]) => ({
    type: 'tableRow',
    content: texts.map((text) => ({ type: 'tableCell', content: [p(text)] })),
  });
  await ana.api(`${base}/pages/${created.id}/revisions`, 'POST', {
    baseRevisionId: null,
    content: {
      type: 'doc',
      content: [
        {
          type: 'heading',
          attrs: { level: 2 },
          content: [{ type: 'text', text: 'Portas do servidor' }],
        },
        p('O servidor responde na porta 80 para todo mundo da equipe, dentro e fora da rede.'),
        {
          type: 'bulletList',
          content: ['Conferir o firewall', 'Avisar o plantão'].map((text) => ({
            type: 'listItem',
            content: [p(text)],
          })),
        },
        { type: 'table', content: [cells('web', '8104'), cells('collab', '1234')] },
        { type: 'codeBlock', content: [{ type: 'text', text: 'ss -ltn\ncurl localhost' }] },
        p('Fim do guia.'),
      ],
    },
  });

  const draft = `/w/${slug}/p/${created.id}`;
  const marks = (page: Page, who: string) => page.locator(`.blame-mark[title^="${who} ·"]`);
  await ana.page.goto(draft);
  await expect(ana.page.getByText('Ao vivo')).toBeVisible();
  await bia.page.goto(draft);
  await expect(bia.page.getByText('Ao vivo')).toBeVisible();

  // Ana abre a autoria; tudo é dela. O editor some da tela, mas a sessão continua.
  await ana.page.getByRole('button', { name: 'Autoria' }).click();
  await expect(marks(ana.page, 'você').first()).toBeVisible();
  await expect(ana.page.getByRole('button', { name: /^você 100%/ })).toBeVisible();

  // Bia escreve no fim: aparece para a Ana sem recarregar, só no que a Bia escreveu.
  await bia.page.locator('.ProseMirror').getByText('Fim do guia.').click();
  await bia.page.keyboard.press('End');
  await bia.page.keyboard.type(' Revisado hoje.');
  await expect(marks(ana.page, 'Bia Revisora')).toHaveText(['Revisado hoje.'], { timeout: 20_000 });
  await expect(marks(ana.page, 'você').first()).toHaveText('Portas do servidor');

  // Clique no trecho: quem e quando. Destaque: apaga o que é dos outros.
  await marks(ana.page, 'Bia Revisora').click();
  await expect(ana.page.locator('app-page-blame .detail')).toContainText(
    /Bia Revisora · .*“Revisado hoje\.”/,
  );
  await ana.page
    .getByRole('button', { name: /^Bia Revisora/ })
    .first()
    .click();
  await expect(ana.page.locator('.blame-mark--dim').first()).toHaveText('Portas do servidor');
  await expect(marks(ana.page, 'Bia Revisora')).not.toHaveClass(/blame-mark--dim/);
  await shot(ana.page, 'rascunho-destaque');
  await ana.page
    .getByRole('button', { name: /^Bia Revisora/ })
    .first()
    .click();
  expect(await problems(ana.page)).toEqual([]);
  await shot(ana.page, 'rascunho');

  // A margem acompanha o bloco certo.
  const line = ana.page.getByRole('button', { name: /Bia Revisora, .*Fim do guia/ });
  const paragraph = ana.page.locator('app-page-blame p', { hasText: 'Fim do guia.' });
  const [lineBox, textBox] = [await line.boundingBox(), await paragraph.boundingBox()];
  expect(Math.abs(lineBox!.y - textBox!.y)).toBeLessThan(6);

  // Voltar ao editor: a sessão não caiu e o texto está lá.
  await ana.page.getByRole('button', { name: 'Autoria' }).click();
  await expect(ana.page.locator('app-page-blame')).toHaveCount(0);
  await expect(ana.page.locator('.ProseMirror')).toContainText('Revisado hoje.');
  await expect(ana.page.getByText('Ao vivo')).toBeVisible();

  // Publica: a versão oficial guarda a mesma autoria, mesmo com o pedido feito pela Ana.
  const request = await ana.api<{ id: string }>(
    `${base}/pages/${created.id}/promotions`,
    'POST',
    {},
  );
  await ana.api(`${base}/promotions/${request.id}/approve`, 'POST', {});
  await bia.page.setViewportSize({ width: 390, height: 844 });
  await bia.page.goto(`${draft}/prod`);
  await bia.page.getByRole('button', { name: 'Autoria' }).click();
  await expect(marks(bia.page, 'você')).toHaveText(['Revisado hoje.']);
  await expect(marks(bia.page, 'Ana Autora').first()).toHaveText('Portas do servidor');
  await marks(bia.page, 'você').click();
  expect(await problems(bia.page)).toEqual([]);
  // Tema claro: as mesmas cores sobre fundo branco.
  await bia.page.evaluate(() => document.documentElement.setAttribute('data-theme', 'light'));
  expect(await problems(bia.page)).toEqual([]);
  await shot(bia.page, 'publicado-celular-claro');
  await shot(bia.page, 'publicado-celular');

  await bia.page.context().close();
  await ana.page.context().close();
});

/** Imagem para conferir a olho (só com SHOTS=pasta). */
async function shot(page: Page, name: string): Promise<void> {
  const folder = process.env['SHOTS'];
  if (folder) await page.screenshot({ path: `${folder}/${name}.png`, fullPage: true });
}
