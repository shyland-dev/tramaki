import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { signUp, stamp } from './helpers.ts';

// A sessão ao vivo pode fechar entre a resposta do server e a conexão com o collab (#378). Aqui a resposta
// aponta para uma sessão que não existe, e o collab recusa do mesmo jeito, sem depender do tempo.
test('recusa ao entrar na sessao tenta de novo antes de avisar', async ({ browser }) => {
  const ana = await signUp(browser, 'Ana Volta');
  const slug = `volta-${stamp}`;
  const ws = await ana.api<{ id: string }>('/api/auth/organization/create', 'POST', {
    name: 'Volta',
    slug,
  });
  const base = `/api/workspaces/${ws.id}`;
  const space = await ana.api<{ id: string }>(`${base}/spaces`, 'POST', { name: 'Guia' });
  const doc = await ana.api<{ id: string }>(`${base}/spaces/${space.id}/pages`, 'POST', {
    title: 'Comandos',
  });

  let calls = 0;
  let rejections = 1;
  await ana.page.route(`**/pages/${doc.id}/session`, async (route) => {
    if (route.request().method() !== 'POST') return route.continue();
    calls += 1;
    if (calls > rejections) return route.continue();
    const response = await route.fetch();
    await route.fulfill({ response, json: { ...(await response.json()), id: randomUUID() } });
  });
  const editor = ana.page.locator('.tiptap');
  const warning = ana.page.getByText(/Não deu para entrar na sessão ao vivo/);

  await ana.page.goto(`/w/${slug}/p/${doc.id}`);
  await expect(editor).toHaveAttribute('contenteditable', 'true');
  await expect.poll(() => calls).toBe(2);
  // Dá para escrever: a segunda sessão é de verdade.
  await editor.click();
  await ana.page.keyboard.type('Entrei de novo');
  await expect(editor).toContainText('Entrei de novo');
  await expect(warning).toHaveCount(0);

  // Recusada de novo: avisa e fica só na leitura, sem insistir.
  calls = 0;
  rejections = 2;
  await ana.page.reload();
  await expect(warning).toBeVisible();
  await expect(editor).toHaveAttribute('contenteditable', 'false');
  expect(calls).toBe(2);
});
