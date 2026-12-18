import { expect, test, type Page } from '@playwright/test';
import { blockers } from './axe.ts';
import { addMember, signUp, stamp } from './helpers.ts';

/** Seleciona um trecho do texto como a pessoa faria, sem depender do lugar dele na tela. */
const select = (page: Page, text: string) =>
  page.evaluate((quote) => {
    const root = document.querySelector('.tramaki-document')!;
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    while (walker.nextNode()) {
      const at = walker.currentNode.textContent!.indexOf(quote);
      if (at < 0) continue;
      const range = document.createRange();
      range.setStart(walker.currentNode, at);
      range.setEnd(walker.currentNode, at + quote.length);
      const selection = document.getSelection()!;
      selection.removeAllRanges();
      selection.addRange(range);
      return;
    }
    throw new Error(`Trecho ausente: ${quote}`);
  }, text);

// Comentários no texto (ADR 0036): comentar um trecho, ver ao vivo, responder pela notificação e resolver.
for (const [device, viewport] of [
  ['desktop', { width: 1366, height: 768 }],
  ['phone', { width: 390, height: 844 }],
] as const)
  test(`comentarios ancorados (${device})`, async ({ browser }) => {
    test.setTimeout(90_000);
    const ana = await signUp(browser, `Ana Comenta ${device}`, viewport);
    const leo = await signUp(browser, `Leo Comenta ${device}`, viewport);
    const slug = `comentarios-${device}-${stamp}`;
    const workspace = await ana.api<{ id: string }>('/api/auth/organization/create', 'POST', {
      name: `Comentarios ${stamp}`,
      slug,
    });
    await addMember(ana, leo, workspace.id, 'viewer');
    const base = `/api/workspaces/${workspace.id}`;
    const space = await ana.api<{ id: string }>(`${base}/spaces`, 'POST', { name: 'Guia' });
    const created = await ana.api<{ id: string }>(`${base}/spaces/${space.id}/pages`, 'POST', {
      title: 'Deploy',
    });
    await ana.api(`${base}/pages/${created.id}/revisions`, 'POST', {
      baseRevisionId: null,
      content: {
        type: 'doc',
        content: ['Antes do deploy rode os testes.', 'Depois avise o time no canal.'].map(
          (text) => ({ type: 'paragraph', content: [{ type: 'text', text }] }),
        ),
      },
    });
    const path = `/w/${slug}/p/${created.id}`;
    await ana.page.goto(path);
    await expect(ana.page.locator('.tramaki-document')).toContainText('avise o time');

    // O Leitor comenta um trecho e menciona a Ana.
    await leo.page.goto(path);
    await expect(leo.page.locator('.tramaki-document')).toContainText('avise o time');
    await select(leo.page, 'avise o time');
    const floating = leo.page.locator('.floating');
    await expect(floating).toBeVisible();
    if (process.env['SHOTS'])
      await leo.page.screenshot({ path: `${process.env['SHOTS']}/comment-select-${device}.png` });
    await floating.click();
    const field = leo.page.getByLabel('Comentar este trecho');
    await field.pressSequentially('Qual canal? @Ana');
    await leo.page.getByRole('option').first().click();
    await leo.page
      .getByRole('dialog')
      .getByRole('button', { name: 'Comentar', exact: true })
      .click();
    await expect(leo.page.getByRole('article')).toContainText('avise o time');
    if (process.env['SHOTS'])
      await leo.page.screenshot({ path: `${process.env['SHOTS']}/comment-panel-${device}.png` });
    expect(await blockers(leo.page)).toEqual([]);

    // A Ana vê ao vivo, e a marca segue o trecho enquanto ela escreve.
    const mark = ana.page.locator('.tramaki-comment');
    await expect(mark).toHaveText('avise o time');
    await ana.page.locator('.tramaki-document p').first().click();
    // O editor lê o cursor um instante depois do navegador; uma pessoa nunca é tão rápida.
    await ana.page.waitForTimeout(300);
    await ana.page.keyboard.press('Home');
    await ana.page.waitForTimeout(300);
    await ana.page.keyboard.type('Sempre: ');
    await expect(ana.page.locator('.tramaki-document')).toContainText('Sempre: Antes');
    await expect(mark).toHaveText('avise o time');
    if (process.env['SHOTS'])
      await ana.page.screenshot({ path: `${process.env['SHOTS']}/comment-mark-${device}.png` });
    expect(await blockers(ana.page)).toEqual([]);

    // A notificação abre a página já na conversa.
    await ana.page.goto(`/w/${slug}`);
    await ana.page.getByRole('button', { name: /Notificações/ }).click();
    await expect(ana.page.getByText(/mencionou você num comentário em "Deploy"/)).toBeVisible();
    // Sem service worker (ng serve) não há push: a opção explica em vez de falhar (ADR 0037).
    await expect(ana.page.getByRole('switch', { name: 'Avisar neste aparelho' })).toBeDisabled();
    await expect(ana.page.getByText(/não recebe avisos com o app fechado/)).toBeVisible();
    if (process.env['SHOTS'])
      await ana.page.screenshot({ path: `${process.env['SHOTS']}/push-panel-${device}.png` });
    expect(await blockers(ana.page)).toEqual([]);
    await ana.page.getByRole('link', { name: 'Abrir', exact: true }).first().click();
    const thread = ana.page.getByRole('article');
    await expect(thread).toContainText('Qual canal?');
    await expect(ana.page).not.toHaveURL(/comment=/);
    await thread.getByRole('button', { name: 'Responder' }).click();
    await ana.page.getByLabel('Sua resposta').fill('O geral');
    await ana.page.getByRole('button', { name: 'Enviar resposta' }).click();
    await expect(thread).toContainText('O geral');
    await expect(leo.page.getByRole('article')).toContainText('O geral');

    // Mostrar no texto fecha o painel e leva ao balão.
    await thread.getByRole('button', { name: 'avise o time' }).click();
    await expect(ana.page.getByRole('article')).toHaveCount(0);
    await expect(ana.page.locator('.tramaki-comment-pin')).toBeFocused();
    await ana.page.locator('.tramaki-comment-pin').click();
    await ana.page.getByRole('button', { name: 'Resolver' }).click();
    await expect(ana.page.getByText('Nenhum comentário aberto')).toBeVisible();
    await ana.page.getByRole('button', { name: 'Ver 1 resolvido' }).click();
    await expect(thread).toContainText(/Resolvido por Ana Comenta/);
    await expect(leo.page.locator('.tramaki-comment')).toHaveCount(0);
  });

// O botão de comentar aparece onde a seleção terminou, mesmo quando ela pega uma tabela de largura total.
test('botao de comentar perto do cursor', async ({ browser }) => {
  const ana = await signUp(browser, 'Ana Cursor', { width: 1366, height: 768 });
  const slug = `comentar-cursor-${stamp}`;
  const workspace = await ana.api<{ id: string }>('/api/auth/organization/create', 'POST', {
    name: `Cursor ${stamp}`,
    slug,
  });
  const base = `/api/workspaces/${workspace.id}`;
  const space = await ana.api<{ id: string }>(`${base}/spaces`, 'POST', { name: 'Guia' });
  const { id } = await ana.api<{ id: string }>(`${base}/spaces/${space.id}/pages`, 'POST', {
    title: 'Cursor',
  });
  const paragraph = (text: string) => ({ type: 'paragraph', content: [{ type: 'text', text }] });
  const cell = (type: string, text: string) => ({ type, content: [paragraph(text)] });
  await ana.api(`${base}/pages/${id}/revisions`, 'POST', {
    baseRevisionId: null,
    content: {
      type: 'doc',
      content: [
        paragraph('Começo do trecho'),
        {
          type: 'table',
          content: [
            { type: 'tableRow', content: ['A', 'B', 'C'].map((t) => cell('tableHeader', t)) },
            { type: 'tableRow', content: ['1', '2', '3'].map((t) => cell('tableCell', t)) },
          ],
        },
        paragraph('Fim'),
        paragraph('Depois'),
      ],
    },
  });
  const { page } = ana;
  await page.goto(`/w/${slug}/p/${id}`);
  const document = page.locator('.tramaki-document');
  await expect(document).toContainText('Depois');

  // O retângulo do texto, e não do parágrafo, que ocupa a largura toda.
  const textBox = (text: string) =>
    page.evaluate((quote) => {
      const root = window.document.querySelector('.tramaki-document')!;
      const walker = window.document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
      while (walker.nextNode())
        if (walker.currentNode.textContent === quote) {
          const range = window.document.createRange();
          range.selectNodeContents(walker.currentNode);
          const { x, y, width, height } = range.getBoundingClientRect();
          return { x, y, width, height };
        }
      throw new Error(`Texto ausente: ${quote}`);
    }, text);
  const start = await textBox('Começo do trecho');
  const end = await textBox('Fim');
  const release = { x: end.x + end.width, y: end.y + end.height / 2 };
  await page.mouse.move(start.x + 1, start.y + start.height / 2);
  await page.mouse.down();
  await page.mouse.move(release.x, release.y, { steps: 8 });
  await page.mouse.up();
  const floating = page.locator('.floating');
  await expect(floating).toBeVisible();
  if (process.env['SHOTS'])
    await page.screenshot({ path: `${process.env['SHOTS']}/comment-cursor.png` });
  const box = (await floating.boundingBox())!;
  const distance = (x: number, y: number) =>
    Math.hypot(
      Math.max(box.x - x, 0, x - box.x - box.width),
      Math.max(box.y - y, 0, y - box.y - box.height),
    );
  expect(distance(release.x, release.y)).toBeLessThan(40);

  // No teclado, o botão segue a ponta da seleção.
  await document.getByText('Depois').click();
  await page.keyboard.press('End');
  await page.keyboard.press('Shift+Home');
  const line = await textBox('Depois');
  // O clique fecha o botão e a seleção nova o abre de novo: espera ele reaparecer no lugar novo.
  await expect
    .poll(async () => {
      const moved = await floating.boundingBox();
      return !!moved && Math.abs(moved.x + moved.width / 2 - line.x) < 60 && moved.y > line.y;
    })
    .toBe(true);
  expect(await blockers(page)).toEqual([]);
  await page.context().close();
});
