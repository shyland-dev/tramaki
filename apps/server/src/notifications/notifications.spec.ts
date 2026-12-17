import { randomBytes } from 'node:crypto';
import { eq, schema } from '@tramaki/db';
import type { NotificationList } from '@tramaki/shared';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createTestApp, hasDatabase, uniqueEmail, type TestApp } from '../testing/test-app.js';
import { notifyPendingInvitations } from './notifications.js';
import { invitationNotificationState } from './notifications.service.js';

describe('invitationNotificationState', () => {
  const now = new Date('2026-12-15T12:00:00Z');
  const later = new Date('2026-12-16T12:00:00Z');
  const earlier = new Date('2026-12-14T12:00:00Z');

  it('pendente dentro do prazo, vencido vira expired', () => {
    expect(invitationNotificationState('pending', later, now)).toBe('pending');
    expect(invitationNotificationState('pending', earlier, now)).toBe('expired');
  });

  it('aceito e recusado ficam; o resto é cancelado', () => {
    expect(invitationNotificationState('accepted', later, now)).toBe('accepted');
    expect(invitationNotificationState('rejected', later, now)).toBe('rejected');
    expect(invitationNotificationState('canceled', later, now)).toBe('canceled');
  });
});

describe.skipIf(!hasDatabase)(
  'notificações de convite para workspace (ADR 0028, integração)',
  () => {
    let t: TestApp;
    let owner: Awaited<ReturnType<TestApp['signUp']>>;
    let workspaceId: string;

    beforeAll(async () => {
      t = await createTestApp();
      owner = await t.signUp('Dona');
      const created = await t.request('POST', '/api/auth/organization/create', {
        cookie: owner.cookie,
        body: { name: 'Docs', slug: `ntf-${randomBytes(4).toString('hex')}` },
      });
      workspaceId = ((await created.json()) as { id: string }).id;
    });
    afterAll(() => t?.close());

    async function invite(email: string): Promise<string> {
      const response = await t.request('POST', '/api/auth/organization/invite-member', {
        cookie: owner.cookie,
        body: { email, role: 'editor', organizationId: workspaceId },
      });
      expect(response.status).toBe(200);
      return ((await response.json()) as { id: string }).id;
    }

    async function list(cookie: string): Promise<NotificationList> {
      const response = await t.request('GET', '/api/me/notifications', { cookie });
      expect(response.status).toBe(200);
      return (await response.json()) as NotificationList;
    }

    it('conta que já existe recebe o convite, aceita e o aviso mostra aceito', async () => {
      const person = await t.signUp('Pessoa');
      const invitationId = await invite(person.email);

      const before = await list(person.cookie);
      expect(before.unread).toBe(1);
      const [item] = before.items;
      expect(item).toMatchObject({
        type: 'workspace.invitation',
        workspaceId,
        read: false,
        state: 'pending',
        data: { invitationId, workspaceName: 'Docs', actorName: 'Dona', role: 'editor' },
      });

      const accept = await t.request('POST', '/api/auth/organization/accept-invitation', {
        cookie: person.cookie,
        body: { invitationId },
      });
      expect(accept.status).toBe(200);
      expect((await list(person.cookie)).items[0]?.state).toBe('accepted');
    });

    it('recusar e cancelar mudam o estado do aviso', async () => {
      const rejecter = await t.signUp('Recusa');
      const rejected = await invite(rejecter.email);
      const reject = await t.request('POST', '/api/auth/organization/reject-invitation', {
        cookie: rejecter.cookie,
        body: { invitationId: rejected },
      });
      expect(reject.status).toBe(200);
      expect((await list(rejecter.cookie)).items[0]?.state).toBe('rejected');

      const other = await t.signUp('Cancelado');
      const canceled = await invite(other.email);
      const cancel = await t.request('POST', '/api/auth/organization/cancel-invitation', {
        cookie: owner.cookie,
        body: { invitationId: canceled },
      });
      expect(cancel.status).toBe(200);
      expect((await list(other.cookie)).items[0]?.state).toBe('canceled');
    });

    it('sem email no servidor, conta criada depois do convite não recebe (usa o link)', async () => {
      const email = uniqueEmail('depois');
      await invite(email);
      const late = await t.signUp('Depois', email);
      expect((await list(late.cookie)).items).toHaveLength(0);
    });

    it('email confirmado depois do convite recebe a notificação', async () => {
      const email = uniqueEmail('confirmado');
      const invitationId = await invite(email);
      const person = await t.signUp('Confirmada', email);
      await notifyPendingInvitations(t.db, { id: person.userId, email, emailVerified: true });
      // Repetir não duplica (uma por pessoa, tipo e referência).
      await notifyPendingInvitations(t.db, { id: person.userId, email, emailVerified: true });
      const { items } = await list(person.cookie);
      expect(items).toHaveLength(1);
      expect(items[0]).toMatchObject({ state: 'pending', data: { invitationId } });
    });

    it('marcar como lidas zera a contagem só da própria pessoa', async () => {
      const person = await t.signUp('Leitora');
      await invite(person.email);
      expect((await list(person.cookie)).unread).toBe(1);
      const read = await t.request('POST', '/api/me/notifications/read', {
        cookie: person.cookie,
        body: {},
      });
      expect(read.status).toBe(204);
      const after = await list(person.cookie);
      expect(after.unread).toBe(0);
      expect(after.items[0]?.read).toBe(true);
      const rows = await t.db
        .select({ readAt: schema.notification.readAt })
        .from(schema.notification)
        .where(eq(schema.notification.userId, person.userId));
      expect(rows.every((row) => row.readAt)).toBe(true);

      const bad = await t.request('POST', '/api/me/notifications/read', {
        cookie: person.cookie,
        body: { ids: 'tudo' },
      });
      expect(bad.status).toBe(400);
    });

    it('marca uma só, volta para não lida e filtra as não lidas', async () => {
      const person = await t.signUp('Organizada');
      const other = await t.signUp('Outra');
      await invite(person.email);
      const second = await t.request('POST', '/api/auth/organization/create', {
        cookie: owner.cookie,
        body: { name: 'Segundo', slug: `ntf-${randomBytes(4).toString('hex')}` },
      });
      await t.request('POST', '/api/auth/organization/invite-member', {
        cookie: owner.cookie,
        body: {
          email: person.email,
          role: 'editor',
          organizationId: ((await second.json()) as { id: string }).id,
        },
      });
      const setRead = (cookie: string, body: object) =>
        t.request('POST', '/api/me/notifications/read', { cookie, body });
      const unreadOnly = async () =>
        (await (
          await t.request('GET', '/api/me/notifications?unread=true', { cookie: person.cookie })
        ).json()) as NotificationList;

      const [first] = (await list(person.cookie)).items;
      expect((await setRead(person.cookie, { ids: [first!.id] })).status).toBe(204);
      expect((await list(person.cookie)).unread).toBe(1);
      const left = await unreadOnly();
      expect(left.items).toHaveLength(1);
      expect(left.items[0]?.id).not.toBe(first!.id);

      // Outra pessoa não mexe nos avisos alheios.
      await setRead(other.cookie, { ids: [first!.id], read: false });
      expect((await list(person.cookie)).unread).toBe(1);

      await setRead(person.cookie, { ids: [first!.id], read: false });
      expect((await list(person.cookie)).unread).toBe(2);
      // Voltar tudo para não lido não existe: precisa dizer quais.
      expect((await setRead(person.cookie, { read: false })).status).toBe(400);
    });

    it('o SSE da pessoa avisa quando chega um convite, sem conteúdo', async () => {
      const person = await t.signUp('Ao vivo');
      const abort = new AbortController();
      const response = await fetch(`${t.url}/api/me/events`, {
        headers: { cookie: person.cookie },
        signal: abort.signal,
      });
      expect(response.status).toBe(200);
      expect(response.headers.get('content-type')).toContain('text/event-stream');
      const reader = response.body!.pipeThrough(new TextDecoderStream()).getReader();
      try {
        await invite(person.email);
        let received = '';
        while (!received.includes('event: notification')) {
          const { value, done } = await reader.read();
          if (done) break;
          received += value;
        }
        expect(received).toContain('event: notification\ndata: 1\n\n');
        expect(received).not.toContain('Docs');
      } finally {
        abort.abort();
      }
    });

    it('sem sessão não lista nem escuta', async () => {
      expect((await t.request('GET', '/api/me/notifications')).status).toBe(401);
      expect((await fetch(`${t.url}/api/me/events`)).status).toBe(401);
    });
  },
);
