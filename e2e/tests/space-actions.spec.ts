import { expect, test } from '@playwright/test';
import { addMember, type Person, signUp, stamp } from './helpers.ts';

test.describe('ações do space (#240, #243)', () => {
  let ana: Person;
  let workspaceId: string;
  const slug = `excluir-space-${stamp}`;

  test.beforeAll(async ({ browser }) => {
    ana = await signUp(browser, 'Ana Spaces');
    const ws = await ana.api<{ id: string }>('/api/auth/organization/create', 'POST', {
      name: 'Spaces',
      slug,
    });
    workspaceId = ws.id;
    const W = `/api/workspaces/${ws.id}`;
    const guide = await ana.api<{ id: string }>(`${W}/spaces`, 'POST', { name: 'Guia' });
    await ana.api(`${W}/spaces`, 'POST', { name: 'Vazio' });
    const page = await ana.api<{ id: string }>(`${W}/spaces/${guide.id}/pages`, 'POST', {
      title: 'Requisitos',
    });
    await ana.api(`${W}/spaces/${guide.id}/pages`, 'POST', { title: 'Rascunho' });
    await ana.api(`${W}/pages/${page.id}/revisions`, 'POST', {
      baseRevisionId: null,
      content: {
        type: 'doc',
        content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Node 24.' }] }],
      },
    });
    const request = await ana.api<{ id: string }>(`${W}/pages/${page.id}/promotions`, 'POST', {});
    await ana.api(`${W}/promotions/${request.id}/approve`, 'POST', {});
  });

  test.afterAll(async () => {
    await ana?.page.context().close();
  });

  test('quem só edita não vê a opção', async ({ browser }) => {
    const leo = await signUp(browser, 'Leo Spaces');
    await addMember(ana, leo, workspaceId, 'editor');
    await leo.page.goto(`/w/${slug}`);
    await expect(leo.page.getByRole('button', { name: 'Nova página' }).first()).toBeVisible();
    await expect(leo.page.getByRole('button', { name: /^Ações do space/ })).toHaveCount(0);
    await leo.page.context().close();
  });

  test('o space aberto continua o mesmo ao trocar de aba, voltar e recarregar', async () => {
    const { page } = ana;
    const vazio = page.getByRole('heading', { name: 'Vazio', exact: true });
    await page.goto(`/w/${slug}`);
    await page.getByRole('button', { name: 'Vazio', exact: true }).click();
    await expect(vazio).toBeVisible();
    await expect(page.getByRole('link', { name: 'Páginas', exact: true })).toHaveAttribute(
      'aria-current',
      'page',
    );
    await page.reload();
    await expect(vazio).toBeVisible();
    await page.getByRole('link', { name: 'Busca' }).click();
    await page.getByRole('link', { name: 'Páginas', exact: true }).click();
    await expect(vazio).toBeVisible();
  });

  test('space com páginas pede o nome; vazio pede só a confirmação', async ({ browser }) => {
    const context = await browser.newContext({
      viewport: { width: 390, height: 844 },
      hasTouch: true,
      isMobile: true,
      storageState: await ana.page.context().storageState(),
    });
    const page = await context.newPage();
    await page.goto(`/w/${slug}`);
    await page.getByRole('button', { name: 'Guia', exact: true }).click();
    await expect(page.getByRole('link', { name: 'Requisitos', exact: true })).toBeVisible();
    await page.getByRole('button', { name: 'Ações do space Guia' }).click();
    await page.getByRole('menuitem', { name: 'Excluir space' }).click();

    const dialog = page.getByRole('dialog', { name: 'Excluir space: Guia' });
    await expect(dialog).toContainText('as 2 páginas do space');
    await expect(dialog).toContainText('publicado (1 página)');
    const confirm = dialog.getByRole('button', { name: 'Excluir space' });
    await dialog.getByLabel(/digite o nome do space/).fill('Gui');
    await expect(confirm).toBeDisabled();
    await dialog.getByLabel(/digite o nome do space/).fill('Guia');
    await confirm.click();
    await expect(page.getByText('Space excluído')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Guia', exact: true })).toHaveCount(0);

    // O foco vai para o título da lista, porque o botão do menu saiu da tela.
    await expect(
      page.getByRole('navigation', { name: 'Spaces' }).getByRole('heading'),
    ).toBeFocused();

    // O outro space assume a seleção.
    await expect(page.getByRole('heading', { name: 'Vazio' })).toBeVisible();
    await page.getByRole('button', { name: 'Ações do space Vazio' }).click();
    await page.getByRole('menuitem', { name: 'Excluir space' }).click();
    await page.getByRole('alertdialog').getByRole('button', { name: 'Excluir' }).click();
    await expect(page.getByText('Nenhum space ainda')).toBeVisible();
    await context.close();
  });
});
