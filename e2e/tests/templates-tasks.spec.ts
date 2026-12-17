import { expect, test } from '@playwright/test';
import { blockers } from './axe.ts';
import { addMember, signUp, stamp } from './helpers.ts';

// Modelos e tarefas (ADR 0038): criar com modelo, passar uma tarefa, marcar como feita e salvar um modelo.
for (const [device, viewport] of [
  ['desktop', { width: 1366, height: 768 }],
  ['phone', { width: 390, height: 844 }],
] as const)
  test(`modelos e tarefas (${device})`, async ({ browser }) => {
    test.setTimeout(90_000);
    const ana = await signUp(browser, `Ana Modelo ${device}`, viewport);
    const leo = await signUp(browser, `Leo Tarefa ${device}`, viewport);
    const slug = `modelos-${device}-${stamp}`;
    const workspace = await ana.api<{ id: string }>('/api/auth/organization/create', 'POST', {
      name: `Modelos ${stamp}`,
      slug,
    });
    await addMember(ana, leo, workspace.id, 'viewer');
    const base = `/api/workspaces/${workspace.id}`;
    const space = await ana.api<{ id: string }>(`${base}/spaces`, 'POST', { name: 'Guia' });
    const shot = async (name: string, page = ana.page) => {
      if (process.env['SHOTS'])
        await page.screenshot({ path: `${process.env['SHOTS']}/${name}-${device}.png` });
    };

    const openNewPage = async (title: string, template: string) => {
      await ana.page.goto(`/w/${slug}?space=${space.id}`);
      await ana.page.getByRole('button', { name: /Nova página|primeira página/ }).click();
      await ana.page.getByLabel('Título').fill(title);
      await ana.page.getByRole('combobox', { name: 'Modelo' }).click();
      await ana.page.getByRole('option', { name: template }).click();
      await expect(ana.page.getByRole('listbox')).toHaveCount(0);
    };

    await openNewPage('Reuniao semanal', 'Ata de reunião');
    await shot('template-dialog');
    expect(await blockers(ana.page)).toEqual([]);
    await ana.page.getByRole('button', { name: 'Criar e abrir' }).click();
    const doc = ana.page.locator('.tramaki-document');
    await expect(doc).toContainText('Decisões');
    await expect(ana.page.getByText('Ao vivo')).toBeVisible();

    // A tarefa ganha um responsável; a de baixo nasce do Enter, e o botão da barra tira da lista.
    const task = doc.locator('ul[data-type="taskList"] > li');
    await task.locator('p').click();
    await ana.page.waitForTimeout(300);
    await ana.page.keyboard.press('End');
    await ana.page.waitForTimeout(300);
    await ana.page.keyboard.press('Enter');
    await ana.page.keyboard.type('Enviar a ata @Leo');
    await ana.page.getByRole('option').first().click();
    await expect(task).toHaveCount(2);
    await expect(ana.page.getByRole('button', { name: 'Lista de tarefas' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    const box = ana.page.getByRole('checkbox', { name: 'Enviar a ata' });
    await box.check();
    await expect(task.nth(1)).toHaveAttribute('data-checked', 'true');
    // No topo: rolada, as abas da página ficam meio cobertas pela barra fixa e o axe reclama do tamanho.
    await ana.page.evaluate(() => scrollTo(0, 0));
    await shot('tasks');
    expect(await blockers(ana.page)).toEqual([]);

    // Quem só lê vê a situação, mas não muda.
    await leo.page.goto(new URL(ana.page.url()).pathname);
    const readOnly = leo.page.getByRole('checkbox', { name: 'Enviar a ata' });
    await expect(readOnly).toBeChecked();
    await expect(readOnly).toBeDisabled();

    // Salva como modelo e usa numa página nova.
    await ana.page.getByRole('button', { name: 'Mais ações' }).click();
    await ana.page.getByRole('menuitem', { name: 'Salvar como modelo' }).click();
    await ana.page.getByLabel('Nome do modelo').fill('Ata do time');
    await shot('template-save');
    expect(await blockers(ana.page)).toEqual([]);
    await ana.page.getByRole('button', { name: 'Salvar modelo' }).click();
    await expect(ana.page.getByText('Modelo "Ata do time" salvo')).toBeVisible();
    await leo.page.goto(`/w/${slug}`);
    await openNewPage('Reuniao do time', 'Ata do time');
    await ana.page.getByRole('button', { name: 'Criar e abrir' }).click();
    await expect(doc).toContainText('Enviar a ata');

    // Sair fecha a sessão e avisa o responsável.
    await openNewPage('Outra', 'Ata do time');
    const notice = leo.page.getByText(/passou uma tarefa para você em "Reuniao semanal"/);
    await leo.page.getByRole('button', { name: /^Notificações, / }).click({ timeout: 20_000 });
    await expect(notice).toBeVisible({ timeout: 20_000 });

    await ana.page.getByRole('button', { name: 'Excluir o modelo Ata do time' }).click();
    await ana.page.getByRole('alertdialog').getByRole('button', { name: 'Excluir' }).click();
    await expect(ana.page.getByRole('combobox', { name: 'Modelo' })).toContainText('em branco');
    await ana.page.context().close();
    await leo.page.context().close();
  });
