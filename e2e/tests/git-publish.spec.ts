import { expect, test } from '@playwright/test';
import { blockers } from './axe.ts';
import { signUp, stamp } from './helpers.ts';

// "Publicar no Git" (ADR 0032). O envio é testado no server com um repositório em memória; aqui, a
// tela, com as respostas da API simuladas (o e2e nunca sai para o GitHub).
test.use({ actionTimeout: 8_000 }); // um clique preso falha no passo dele, com o motivo

for (const [name, viewport] of [
  ['desktop', { width: 1366, height: 900 }],
  ['celular', { width: 390, height: 844 }],
] as const)
  test(`configurar e acompanhar o envio para o Git (${name})`, async ({ browser }) => {
    const ana = await signUp(browser, `Ana Git ${name}`, viewport);
    const slug = `git-${name}-${stamp}`;
    const workspace = await ana.api<{ id: string }>('/api/auth/organization/create', 'POST', {
      name: `Git ${stamp}`,
      slug,
    });
    await ana.api(`/api/workspaces/${workspace.id}/spaces`, 'POST', { name: 'Guia' });

    const targets: Record<string, unknown>[] = [];
    const view = () => ({ providers: [{ provider: 'github', account: 'acme' }], targets });
    let sent: unknown;
    await ana.page.route(`**/api/workspaces/${workspace.id}/git**`, async (route) => {
      if (route.request().url().endsWith('/repositories/github'))
        return route.fulfill({
          json: [
            { name: 'acme/docs', defaultBranch: 'main' },
            { name: 'acme/site', defaultBranch: 'trunk' },
          ],
        });
      if (route.request().method() === 'PUT') {
        sent = route.request().postDataJSON();
        targets.push({
          ...(sent as object),
          spaceId: null,
          spaceName: null,
          status: 'error',
          error: 'conflict',
          errorDetail: 'docs/guia/instalacao/README.md',
          retrying: false,
          lastSyncedAt: '2026-12-17T03:00:00.000Z',
          lastUrl: 'https://github.com/acme/site/pull/7',
          files: 12,
        });
      }
      return route.fulfill({ json: view() });
    });

    const { page } = ana;
    await page.goto(`/w/${slug}/integrations`);
    await page.getByRole('button', { name: 'Adicionar destino' }).click();
    const dialog = page.getByRole('dialog', { name: 'Publicar no Git' });
    await dialog.getByRole('combobox', { name: 'Repositório' }).click();
    await page.getByRole('option', { name: 'acme/site' }).click();
    await expect(dialog.getByLabel('Branch')).toHaveValue('trunk');
    await dialog.getByLabel('Pasta (opcional)').fill('docs');
    await expect(dialog.getByText('docs/guia/instalacao/linux/README.md')).toBeVisible();
    await dialog.locator('shy-segmented-item', { hasText: 'Pull request' }).click();
    await dialog.locator('shy-switch', { hasText: 'Incluir spaces restritos' }).click();
    await expect(dialog.getByText(/Quem tem acesso ao repositório/)).toBeVisible();
    await page.waitForTimeout(400);
    if (process.env.SHOTS)
      await page.screenshot({ path: `${process.env.SHOTS}/git-form-${name}.png` });
    expect(await blockers(page)).toEqual([]);
    await dialog.getByRole('button', { name: 'Salvar e enviar' }).click();

    await expect(page.getByRole('article', { name: 'Workspace inteiro' })).toContainText(
      'docs/guia/instalacao/README.md',
    );
    expect(sent).toEqual({
      provider: 'github',
      repository: 'acme/site',
      branch: 'trunk',
      directory: 'docs',
      layout: 'directories',
      mode: 'pull',
      includeRestricted: true,
    });
    await page.getByRole('article', { name: 'Workspace inteiro' }).scrollIntoViewIfNeeded();
    await page.waitForTimeout(400);
    if (process.env.SHOTS)
      await page.screenshot({ path: `${process.env.SHOTS}/git-list-${name}.png` });
    expect(await blockers(page)).toEqual([]);
    await page.context().close();
  });
