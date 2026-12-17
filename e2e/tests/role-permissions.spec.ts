import { expect, test } from '@playwright/test';
import { addMember, signUp, stamp } from './helpers.ts';

// Permissões por papel (ADR 0031): a admin desliga na aba Membros e a tela da outra pessoa muda.
test('leitor sem rascunhos vê só o publicado, e a mudança chega ao vivo', async ({ browser }) => {
  const ana = await signUp(browser, 'Ana Dona Papel');
  const leo = await signUp(browser, 'Leo Leitor Papel', { width: 390, height: 844 });
  const slug = `papel-${stamp}`;
  const workspace = await ana.api<{ id: string }>('/api/auth/organization/create', 'POST', {
    name: `Papel ${stamp}`,
    slug,
  });
  await addMember(ana, leo, workspace.id, 'viewer');
  const base = `/api/workspaces/${workspace.id}`;
  const space = await ana.api<{ id: string }>(`${base}/spaces`, 'POST', { name: 'Guia' });
  const newPage = async (title: string, text: string) => {
    const page = await ana.api<{ id: string }>(`${base}/spaces/${space.id}/pages`, 'POST', {
      title,
    });
    await ana.api(`${base}/pages/${page.id}/revisions`, 'POST', {
      content: { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text }] }] },
      baseRevisionId: null,
    });
    return page.id;
  };
  const official = await newPage('Regras', 'texto oficial');
  await newPage('Segredo', 'ainda em rascunho');
  const request = await ana.api<{ id: string }>(`${base}/pages/${official}/promotions`, 'POST', {});
  await ana.api(`${base}/promotions/${request.id}/approve`, 'POST', {});

  await leo.page.goto(`/w/${slug}`);
  await expect(leo.page.getByRole('link', { name: 'Segredo' })).toBeVisible();

  await ana.page.goto(`/w/${slug}/members`);
  const viewer = ana.page.getByRole('group', { name: 'Leitor' });
  const drafts = viewer.getByRole('switch', { name: 'Ver rascunhos' });
  await expect(drafts).toBeChecked();
  await viewer.getByText('Ver rascunhos', { exact: true }).click();
  await expect(drafts).not.toBeChecked();
  await expect(ana.page.getByText('Permissões de Leitor atualizadas')).toBeVisible();
  if (process.env.SHOTS)
    await ana.page.screenshot({ path: `${process.env.SHOTS}/papeis.png`, fullPage: true });

  // Sem recarregar: sai dos rascunhos e cai no Publicado.
  await expect(leo.page).toHaveURL(`/w/${slug}/production`, { timeout: 15_000 });
  const sections = leo.page.getByRole('navigation', { name: 'Seções do workspace' });
  await expect(sections.getByRole('link')).toHaveCount(4);
  if (process.env.SHOTS)
    await leo.page.screenshot({ path: `${process.env.SHOTS}/leitor.png`, fullPage: true });

  // Link de rascunho recebido de outra pessoa abre a versão oficial.
  await leo.page.goto(`/w/${slug}/p/${official}`);
  await expect(leo.page).toHaveURL(`/w/${slug}/p/${official}/prod`);
  await expect(leo.page.getByText('texto oficial')).toBeVisible();

  await viewer.getByText('Ver rascunhos', { exact: true }).click();
  await expect(drafts).toBeChecked();
  await leo.page.goto(`/w/${slug}`);
  await expect(leo.page.getByRole('link', { name: 'Segredo' })).toBeVisible();

  await leo.page.context().close();
  await ana.page.context().close();
});
