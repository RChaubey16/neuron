import { randomUUID } from 'node:crypto';
import type { MessagePage } from '@neuron/core';
import { MessageEventType, MessageStatus, type User } from '@neuron/db';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  createApiKey,
  createTestApp,
  createUser,
  resetDatabase,
  sessionCookie,
  type TestApp,
} from './support/test-app.js';

describe('Message log for the dashboard (e2e)', () => {
  let t: TestApp;
  let user: User;
  let cookie: string;
  let apiKey: { id: string; key: string };

  beforeAll(async () => {
    t = await createTestApp();
  });

  beforeEach(async () => {
    await resetDatabase(t.prisma);
    user = await createUser(t.prisma);
    cookie = await sessionCookie(t.auth, user);
    apiKey = await createApiKey(t.prisma, user.id, 'production');
  });

  afterAll(async () => {
    await t.app.close();
  });

  const server = () => t.app.getHttpServer();
  const get = (path: string, as = cookie) => request(server()).get(path).set('Cookie', as);

  /** Stores a message `minutesAgo` minutes old, as the API and worker would leave it. */
  async function createMessage(
    minutesAgo: number,
    overrides: { status?: MessageStatus; userId?: string; apiKeyId?: string } = {},
  ): Promise<string> {
    const message = await t.prisma.message.create({
      data: {
        userId: overrides.userId ?? user.id,
        apiKeyId: overrides.apiKeyId ?? apiKey.id,
        from: 'Neuron <noreply@neuron.test>',
        to: `recipient-${minutesAgo}@example.com`,
        subject: `Message from ${minutesAgo} minutes ago`,
        html: '<p>Hello</p>',
        text: 'Hello',
        status: overrides.status ?? MessageStatus.sent,
        attempts: 1,
        createdAt: new Date(Date.now() - minutesAgo * 60_000),
      },
    });
    return message.id;
  }

  describe('access', () => {
    it.each(['/messages', `/messages/${randomUUID()}`])('%s needs a session', async (path) => {
      await request(server()).get(path).expect(401);
    });

    it('does not accept an API key instead of a session', async () => {
      await request(server())
        .get('/messages')
        .set('Authorization', `Bearer ${apiKey.key}`)
        .expect(401);
    });
  });

  describe('GET /messages', () => {
    it('lists the user’s messages newest first, without their content', async () => {
      const older = await createMessage(10);
      const newer = await createMessage(1, { status: MessageStatus.failed });

      const body = (await get('/messages').expect(200)).body as MessagePage;

      expect(body.nextCursor).toBeNull();
      expect(body.messages.map((m) => m.id)).toEqual([newer, older]);
      expect(body.messages[0]).toEqual({
        id: newer,
        to: 'recipient-1@example.com',
        subject: 'Message from 1 minutes ago',
        status: 'failed',
        templateId: null,
        attempts: 1,
        createdAt: expect.any(String) as string,
        sentAt: null,
        apiKey: { id: apiKey.id, name: 'production', prefix: expect.any(String) as string },
      });
    });

    it('returns an empty page when there are no messages', async () => {
      expect((await get('/messages').expect(200)).body).toEqual({ messages: [], nextCursor: null });
    });

    it('never lists another user’s messages', async () => {
      const other = await createUser(t.prisma, { email: 'second@example.com' });
      const otherKey = await createApiKey(t.prisma, other.id);
      await createMessage(1, { userId: other.id, apiKeyId: otherKey.id });
      const mine = await createMessage(2);

      const body = (await get('/messages').expect(200)).body as MessagePage;

      expect(body.messages.map((m) => m.id)).toEqual([mine]);
    });

    it('filters by status', async () => {
      await createMessage(3, { status: MessageStatus.sent });
      const failed = await createMessage(2, { status: MessageStatus.failed });
      await createMessage(1, { status: MessageStatus.queued });

      const body = (await get('/messages?status=failed').expect(200)).body as MessagePage;

      expect(body.messages.map((m) => m.id)).toEqual([failed]);
    });

    it('pages through every message once, using nextCursor', async () => {
      const ids = [];
      for (let minutesAgo = 5; minutesAgo >= 1; minutesAgo--)
        ids.unshift(await createMessage(minutesAgo));

      const seen: string[] = [];
      let path = '/messages?limit=2';
      for (;;) {
        const page = (await get(path).expect(200)).body as MessagePage;
        seen.push(...page.messages.map((m) => m.id));
        if (!page.nextCursor) break;
        path = `/messages?limit=2&before=${page.nextCursor}`;
      }

      expect(seen).toEqual(ids);
    });

    it('keeps later pages steady when new messages arrive', async () => {
      for (let minutesAgo = 4; minutesAgo >= 1; minutesAgo--) await createMessage(minutesAgo);
      const first = (await get('/messages?limit=2').expect(200)).body as MessagePage;

      await createMessage(0);
      const second = (await get(`/messages?limit=2&before=${first.nextCursor}`).expect(200))
        .body as MessagePage;

      expect(second.messages.map((m) => m.subject)).toEqual([
        'Message from 3 minutes ago',
        'Message from 4 minutes ago',
      ]);
    });

    it('orders messages created in the same millisecond, without losing any', async () => {
      const at = new Date();
      for (let i = 0; i < 3; i++) {
        await t.prisma.message.create({
          data: {
            userId: user.id,
            apiKeyId: apiKey.id,
            from: 'Neuron <noreply@neuron.test>',
            to: `same-${i}@example.com`,
            subject: 'Same time',
            html: '<p>x</p>',
            createdAt: at,
          },
        });
      }

      const first = (await get('/messages?limit=2').expect(200)).body as MessagePage;
      const second = (await get(`/messages?limit=2&before=${first.nextCursor}`).expect(200))
        .body as MessagePage;

      const all = [...first.messages, ...second.messages].map((m) => m.id);
      expect(new Set(all).size).toBe(3);
      expect(second.nextCursor).toBeNull();
    });

    it.each([
      ['an unknown status', '/messages?status=delivered', /status must be one of/],
      ['a cursor that is not an ID', '/messages?before=abc', /before must be a message ID/],
      ['a page size of 0', '/messages?limit=0', /limit must not be less than 1/],
      ['a page size over 100', '/messages?limit=101', /limit must not be greater than 100/],
      ['an unknown parameter', '/messages?sort=asc', /property sort should not exist/],
    ])('returns 400 for %s', async (_label, path, message) => {
      const response = await get(path).expect(400);

      expect(JSON.stringify(response.body)).toMatch(message);
    });

    it('returns 400 for a cursor that is another user’s message', async () => {
      const other = await createUser(t.prisma, { email: 'second@example.com' });
      const otherKey = await createApiKey(t.prisma, other.id);
      const theirs = await createMessage(1, { userId: other.id, apiKeyId: otherKey.id });

      const response = await get(`/messages?before=${theirs}`).expect(400);

      expect((response.body as { message: string }).message).toMatch(/one of your messages/);
    });
  });

  describe('GET /messages/:id', () => {
    it('returns the message with its content and timeline', async () => {
      const id = await createMessage(1);
      await t.prisma.messageEvent.createMany({
        data: [
          { messageId: id, type: MessageEventType.queued, attempt: 0 },
          {
            messageId: id,
            type: MessageEventType.attempt_failed,
            attempt: 1,
            error: 'timeout',
            createdAt: new Date(Date.now() + 1_000),
          },
        ],
      });

      const body = (await get(`/messages/${id}`).expect(200)).body as Record<string, unknown>;

      expect(body).toMatchObject({
        id,
        from: 'Neuron <noreply@neuron.test>',
        html: '<p>Hello</p>',
        text: 'Hello',
        providerMessageId: null,
        lastError: null,
        apiKey: { id: apiKey.id, name: 'production' },
      });
      expect((body['events'] as { type: string }[]).map((e) => e.type)).toEqual([
        'queued',
        'attempt_failed',
      ]);
    });

    it('returns 404 for another user’s message, as for an unknown one', async () => {
      const other = await createUser(t.prisma, { email: 'second@example.com' });
      const otherKey = await createApiKey(t.prisma, other.id);
      const theirs = await createMessage(1, { userId: other.id, apiKeyId: otherKey.id });

      const forOther = await get(`/messages/${theirs}`).expect(404);
      const forUnknown = await get(`/messages/${randomUUID()}`).expect(404);

      expect(forOther.body).toEqual(forUnknown.body);
    });

    it('returns 400 for an ID that is not a UUID', async () => {
      await get('/messages/not-an-id').expect(400);
    });
  });
});
