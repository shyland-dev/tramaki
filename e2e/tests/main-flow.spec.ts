import { expect, test } from '@playwright/test';
import { addMember, type Person, signUp, stamp } from './helpers.ts';

// Fluxo principal de ponta a ponta: cadastro → workspace → página → sessão ao vivo a dois →
// pedido de publicação → aprovação por um revisor → leitura da Produção.
test.describe.serial('fluxo principal', () => {
  let ana: Person;
  let workspace: { id: string; slug: string };
  let pageUrl: string;

  test.afterAll(async () => {
    await ana?.page.context().close();
  });

  test('cadastro e criação do workspace', async ({ browser }) => {
    ana = await signUp(browser, 'Ana Lima');
    const { page } = ana;
    await page.getByRole('button', { name: 'Criar workspace' }).click();
    await page.getByLabel('Nome').fill(`Manual ${stamp}`);
    await expect(page.getByLabel('Endereço')).toHaveValue(`manual-${stamp}`);
    await page.getByRole('button', { name: 'Criar', exact: true }).click();
    await expect(page).toHaveURL(`/w/manual-${stamp}`);
    await expect(page.getByRole('heading', { name: `Manual ${stamp}` })).toBeVisible();
    const list = await ana.api<{ id: string; slug: string }[]>('/api/auth/organization/list');
    workspace = list.find((item) => item.slug === `manual-${stamp}`)!;
  });

  test('criar space e página', async () => {
    const { page } = ana;
    await page.getByRole('button', { name: 'Novo space', exact: true }).click();
    const spaceDialog = page.getByRole('dialog', { name: 'Novo space' });
    await spaceDialog.getByLabel('Nome', { exact: true }).fill('Guia');
    await spaceDialog.getByRole('button', { name: 'Criar space' }).click();
    await expect(page.getByRole('heading', { name: 'Guia' })).toBeVisible();
    // "Criar a primeira página" cria e já abre o editor (#158).
    await page.getByRole('button', { name: 'Criar a primeira página' }).click();
    const pageDialog = page.getByRole('dialog', { name: 'Nova página' });
    await pageDialog.getByLabel('Título').fill('Instalação');
    await pageDialog.getByRole('button', { name: 'Criar e abrir' }).click();
    await expect(page.getByRole('heading', { name: 'Instalação' })).toBeVisible();
    pageUrl = new URL(page.url()).pathname;
  });

  test('editar ao vivo e o rascunho fica salvo', async () => {
    const { page } = ana;
    await expect(page.getByText('Ao vivo')).toBeVisible();
    const editor = page.locator('.ProseMirror');
    await editor.click();
    await page.keyboard.type('Baixe o instalador e execute como administrador.');
    // O collab grava o rascunho alguns segundos depois da última tecla.
    await page.waitForTimeout(4_000);
    await page.reload();
    await expect(page.locator('.ProseMirror')).toContainText('execute como administrador');
  });

  test('o X fecha os painéis do editor (link, publicação e atividade)', async () => {
    const { page } = ana;
    const panels = [
      { open: page.getByRole('button', { name: 'Link', exact: true }), heading: 'Link' },
      {
        open: page.getByRole('button', { name: 'Enviar para aprovação' }),
        heading: 'Enviar para aprovação',
      },
      {
        // Atividade fica no menu "Mais ações" (#159).
        open: page.getByRole('menuitem', { name: 'Atividade da página' }),
        before: page.getByRole('button', { name: 'Mais ações da página' }),
        heading: 'Atividade da página',
      },
    ];
    for (const { open, before, heading } of panels) {
      if (before) await before.click();
      await open.click();
      const panel = page.getByRole('dialog', { name: heading });
      await expect(panel).toBeVisible();
      await panel.getByRole('button', { name: 'Fechar' }).click();
      await expect(panel).toBeHidden();
    }
  });

  test('sessão a dois: cada um vê o texto e a presença do outro', async ({ browser }) => {
    const leo = await signUp(browser, 'Leo Costa');
    await addMember(ana, leo, workspace.id, 'editor');
    await leo.page.goto(pageUrl);
    await expect(leo.page.getByText('Ao vivo')).toBeVisible();
    await expect(ana.page.getByText('Leo Costa', { exact: true })).toBeAttached();
    await expect(leo.page.getByText('Ana Lima', { exact: true })).toBeAttached();

    await leo.page.locator('.ProseMirror').click();
    await leo.page.keyboard.press('Control+End');
    await leo.page.keyboard.press('Enter');
    await leo.page.keyboard.type('Requer 8 GB de RAM.');
    await expect(ana.page.locator('.ProseMirror')).toContainText('Requer 8 GB de RAM.');
    await leo.page.context().close();
  });

  test('pedir publicação e um revisor aprova', async ({ browser }) => {
    const { page } = ana;
    await page.getByRole('button', { name: 'Enviar para aprovação' }).click();
    const dialog = page.getByRole('dialog', { name: 'Enviar para aprovação' });
    await dialog.getByLabel('O que mudou? (opcional)').fill('Primeira versão do guia');
    await dialog.getByRole('button', { name: 'Pedir aprovação' }).click();
    await expect(page.getByText(/aguardando aprovação/)).toBeVisible();

    const bia = await signUp(browser, 'Bia Reis');
    await addMember(ana, bia, workspace.id, 'reviewer');
    await bia.page.goto(`/w/${workspace.slug}/publish`);
    await bia.page.getByRole('link', { name: /Instalação/ }).click();
    await expect(bia.page.getByText('Primeira versão do guia')).toBeVisible();
    await expect(bia.page.locator('li.added').first()).toContainText('execute como administrador');
    await bia.page.getByRole('button', { name: 'Aprovar e publicar' }).click();
    await bia.page
      .getByRole('alertdialog')
      .getByRole('button', { name: 'Aprovar e publicar' })
      .click();
    await expect(bia.page.getByText(/Publicado: a revisão #1 está publicada/)).toBeVisible();

    // Quem pediu é avisado na hora (ADR 0028).
    await page.getByRole('button', { name: 'Notificações, 1 não lida' }).click();
    await expect(page.getByText('Bia Reis aprovou a publicação de "Instalação".')).toBeVisible();
    await page.keyboard.press('Escape');
    await bia.page.context().close();
  });

  test('ler a Produção e o histórico', async () => {
    const { page } = ana;
    await page.goto(`${pageUrl}/prod`);
    await expect(page.getByText('Baixe o instalador e execute como administrador.')).toBeVisible();
    await expect(page.getByText('Requer 8 GB de RAM.')).toBeVisible();
    await expect(page.getByText('Versão oficial', { exact: true })).toBeVisible();
    await page.goto(`${pageUrl}/history`);
    await expect(page.locator('shy-badge').getByText('Publicada', { exact: true })).toBeVisible();
  });

  test('sugerir edição a partir da Produção abre o rascunho no Staging', async () => {
    const { page } = ana;
    await page.goto(`${pageUrl}/prod`);
    await page.getByRole('link', { name: 'Sugerir edição' }).click();
    await expect(page).toHaveURL(pageUrl);
    await expect(page.getByText('Ao vivo')).toBeVisible();
  });

  test('excluir página publicada pede o título (#157)', async () => {
    const { page } = ana;
    await page.goto(`/w/${workspace.slug}`);
    await page.getByRole('button', { name: 'Ações da página Instalação' }).click();
    await page.getByRole('menuitem', { name: 'Excluir página' }).click();
    const dialog = page.getByRole('dialog', { name: /Excluir página publicada/ });
    const confirm = dialog.getByRole('button', { name: 'Excluir página' });
    await expect(confirm).toBeDisabled();
    await dialog.getByLabel(/digite o título da página/).fill('Instala');
    await expect(confirm).toBeDisabled();
    await dialog.getByLabel(/digite o título da página/).fill('Instalação');
    await confirm.click();
    await expect(page.getByText('Página excluída')).toBeVisible();
    await expect(page.getByRole('link', { name: 'Instalação', exact: true })).toHaveCount(0);
  });
});
