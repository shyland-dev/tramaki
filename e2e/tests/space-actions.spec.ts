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

  test('quem só edita não vê Acesso nem Excluir', async ({ browser }) => {
    const leo = await signUp(browser, 'Leo Spaces');
    await addMember(ana, leo, workspaceId, 'editor');
    await leo.page.goto(`/w/${slug}`);
    await expect(leo.page.getByRole('button', { name: 'Nova página' }).first()).toBeVisible();
    await leo.page.getByRole('button', { name: 'Ações do space Guia' }).click();
    await expect(leo.page.getByRole('menuitem', { name: 'Editar space' })).toBeVisible();
    await expect(leo.page.getByRole('menuitem')).toHaveCount(1);
    await leo.page.context().close();
  });

  test('as ações valem para o space da linha, mesmo com outro selecionado (#247, #248)', async () => {
    const { page } = ana;
    await page.goto(`/w/${slug}`);
    await page.getByRole('button', { name: 'Guia', exact: true }).click();

    await page.getByRole('button', { name: 'Ações do space Vazio' }).click();
    await page.getByRole('menuitem', { name: 'Acesso ao space' }).click();
    const access = page.getByRole('dialog', { name: 'Acesso ao space' });
    await expect(access.getByRole('heading', { name: 'Acesso ao space: Vazio' })).toBeVisible();
    await access.getByText('Só as pessoas escolhidas veem este space').click();
    await access.getByRole('button', { name: 'Salvar acesso' }).click();
    await expect(access).toBeHidden();
    const spaces = await ana.api<{ name: string; restricted: boolean }[]>(
      `/api/workspaces/${workspaceId}/spaces`,
    );
    expect(spaces.filter((space) => space.restricted).map((space) => space.name)).toEqual([
      'Vazio',
    ]);

    await page.getByRole('button', { name: 'Ações do space Vazio' }).click();
    await page.getByRole('menuitem', { name: 'Editar space' }).click();
    const edit = page.getByRole('dialog', { name: 'Editar space: Vazio' });
    await expect(edit.getByLabel('Nome')).toHaveValue('Vazio');
    await edit.getByLabel('Nome').fill('Arquivo');
    await edit.getByLabel(/Descrição/).fill('Páginas antigas');
    await edit.getByRole('button', { name: 'Salvar' }).click();
    await expect(page.getByText('Space atualizado')).toBeVisible();
    // Continua no Guia, e o outro aparece com o nome novo.
    await expect(page.getByRole('heading', { name: 'Guia', exact: true })).toBeVisible();
    await page.getByRole('button', { name: /^Arquivo/ }).click();
    await expect(page.getByText('Páginas antigas')).toBeVisible();

    // Limpar a descrição e voltar ao nome original também funciona.
    await page.getByRole('button', { name: 'Ações do space Arquivo' }).click();
    await page.getByRole('menuitem', { name: 'Editar space' }).click();
    const back = page.getByRole('dialog', { name: 'Editar space: Arquivo' });
    await back.getByLabel('Nome').fill('Vazio');
    await back.getByLabel(/Descrição/).fill('');
    await back.getByRole('button', { name: 'Salvar' }).click();
    await expect(page.getByRole('heading', { name: /^Vazio/ })).toBeVisible();
    await expect(page.getByText('Páginas antigas')).toHaveCount(0);
    const vazio = (
      await ana.api<{ id: string; name: string }[]>(`/api/workspaces/${workspaceId}/spaces`)
    ).find((space) => space.name === 'Vazio')!;
    await ana.api(`/api/workspaces/${workspaceId}/spaces/${vazio.id}/access`, 'PUT', {
      restricted: false,
      userIds: [],
    });
  });

  test('no celular, o banner do workspace some dentro de uma página (#249)', async ({
    browser,
  }) => {
    const context = await browser.newContext({
      viewport: { width: 390, height: 844 },
      hasTouch: true,
      isMobile: true,
      storageState: await ana.page.context().storageState(),
    });
    const page = await context.newPage();
    const bannerHeight = async () => (await page.locator('.banner').boundingBox())!.height;
    await page.goto(`/w/${slug}`);
    await expect(page.locator('.banner')).toBeVisible();
    expect(await bannerHeight()).toBeGreaterThan(30);
    await page.getByRole('button', { name: 'Guia', exact: true }).click();
    await page.getByRole('link', { name: 'Requisitos', exact: true }).click();
    await expect(page.getByRole('heading', { name: 'Requisitos' })).toBeVisible();
    await expect.poll(bannerHeight).toBeLessThan(5);
    // Direto pelo endereço também, e o nome do workspace segue para o leitor de tela.
    await page.reload();
    await expect(page.getByRole('heading', { name: 'Requisitos' })).toBeVisible();
    await expect.poll(bannerHeight).toBeLessThan(5);
    await expect(page.getByRole('heading', { level: 1, name: 'Spaces' })).toBeAttached();
    await page.getByRole('link', { name: 'Páginas', exact: true }).click();
    await expect.poll(bannerHeight).toBeGreaterThan(30);
    await context.close();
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
