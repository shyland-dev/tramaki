import { expect, test } from '@playwright/test';
import { signUp, stamp } from './helpers.ts';

// `[[Título]]` salvo antes de a página existir: vira link quando ela é criada, sem salvar de novo.
test('[[Título]] passa a ligar quando a página é criada depois', async ({ browser }) => {
  const ana = await signUp(browser, 'Ana Links');
  const { page } = ana;
  const slug = `links-${stamp}`;
  const workspace = await ana.api<{ id: string }>('/api/auth/organization/create', 'POST', {
    name: 'Links',
    slug,
  });
  const base = `/api/workspaces/${workspace.id}`;
  const space = await ana.api<{ id: string }>(`${base}/spaces`, 'POST', { name: 'Guia' });
  const create = (title: string) =>
    ana.api<{ id: string }>(`${base}/spaces/${space.id}/pages`, 'POST', { title });
  const root = await create('Raiz');
  await ana.api(`${base}/pages/${root.id}/revisions`, 'POST', {
    baseRevisionId: null,
    content: {
      type: 'doc',
      content: [
        { type: 'paragraph', content: [{ type: 'text', text: 'Leia [[Folha]] e [[Nada]].' }] },
      ],
    },
  });
  const request = await ana.api<{ id: string }>(`${base}/pages/${root.id}/promotions`, 'POST', {});
  await ana.api(`${base}/promotions/${request.id}/approve`, 'POST', {});
  const leaf = await create('Folha');

  // Produção: aparece como link, e o texto oficial não mudou.
  await page.goto(`/w/${slug}/p/${root.id}/prod`);
  await expect(page.locator('.ProseMirror .tramaki-page-link')).toHaveText(['Folha']);

  // Sessão ao vivo: o texto vira link clicável sem editar o documento.
  await page.goto(`/w/${slug}/p/${root.id}`);
  await expect(page.getByText('Ao vivo')).toBeVisible();
  const link = page.locator('.ProseMirror').getByRole('link');
  await expect(link).toHaveText(['[[Folha]]']);
  await link.click();
  await expect(page).toHaveURL(new RegExp(`/p/${leaf.id}`));
  await expect(page.getByText('Mencionada em')).toBeVisible();
  await expect(page.getByRole('link', { name: 'Raiz' }).last()).toBeVisible();
  await page.context().close();
});
