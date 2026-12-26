import { type Browser, type Page, expect } from '@playwright/test';

/** Sufixo único por execução: o banco local acumula dados de execuções anteriores. */
export const stamp = `${Date.now()}`;

export interface Person {
  page: Page;
  name: string;
  email: string;
  /** Chamada à API na mesma origem do app (cookie de sessão e Origin do navegador). */
  api<T = unknown>(path: string, method?: string, body?: unknown): Promise<T>;
}

/** Email que o server trata como admin da instalação (playwright.config.ts). */
export const adminEmail = (
  who: 'admin' | 'a11y' | 'rules' | 'config' | 'brand' | 'palette' | 'zoom',
  retry: number,
) => `${who}-${process.env.E2E_RUN}-${retry}@example.com`;

/** Cadastro pela tela, como uma pessoa faria. Cada pessoa tem o próprio contexto (cookies). */
export async function signUp(
  browser: Browser,
  name: string,
  viewport = { width: 1366, height: 768 },
  email = `${name.toLowerCase().replaceAll(' ', '.')}-${stamp}@example.com`,
): Promise<Person> {
  const context = await browser.newContext({ viewport });
  const page = await context.newPage();
  await page.goto('/signup');
  await page.getByLabel('Nome').fill(name);
  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Senha').fill('senha-segura-123');
  await page.getByRole('button', { name: 'Criar conta' }).click();
  await expect(page).toHaveURL('/');
  const api = <T>(path: string, method = 'GET', body?: unknown) =>
    page.evaluate(
      async ([path, method, body]) => {
        const response = await fetch(path, {
          method,
          headers: body ? { 'Content-Type': 'application/json' } : undefined,
          body: body ? JSON.stringify(body) : undefined,
        });
        if (!response.ok) throw new Error(`${method} ${path}: ${response.status}`);
        return response.status === 204 ? null : response.json();
      },
      [path, method, body] as const,
    ) as Promise<T>;
  return { page, name, email, api };
}

/** Convida e aceita pela API: o fluxo de convite não é o foco destes testes. */
export async function addMember(owner: Person, member: Person, workspaceId: string, role: string) {
  const invitation = await owner.api<{ id: string }>(
    '/api/auth/organization/invite-member',
    'POST',
    { email: member.email, role, organizationId: workspaceId },
  );
  await member.api('/api/auth/organization/accept-invitation', 'POST', {
    invitationId: invitation.id,
  });
}
