import { randomUUID } from 'node:crypto';
import { MessageEventType, MessageStatus, type User } from '@neuron/db';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  createApiKey,
  createTestApp,
  createUser,
  resetDatabase,
  resetQueue,
  sessionCookie,
  type TestApp,
} from './support/test-app.js';
import { TEST_EMAIL_FROM } from './support/test-env.mjs';

const validEmail = {
  to: 'recipient@example.com',
  subject: 'Welcome to Neuron',
  html: '<p>Hello!</p>',
};

describe('GET /v1/emails/:id (e2e)', () => {
  let t: TestApp;
  let user: User;
  let apiKey: { id: string; key: string };

  beforeAll(async () => {
    t = await createTestApp();
  });

  beforeEach(async () => {
    await resetDatabase(t.prisma);
    await resetQueue(t.emailQueue);
    user = await createUser(t.prisma);
    apiKey = await createApiKey(t.prisma, user.id);
  });

  afterAll(async () => {
    await t.app.close();
  });

  function getStatus(id: string, key = apiKey.key) {
    return request(t.app.getHttpServer())
      .get(`/v1/emails/${id}`)
      .set('Authorization', `Bearer ${key}`);
  }

  async function sendEmail(key = apiKey.key): Promise<string> {
    const response = await request(t.app.getHttpServer())
      .post('/v1/emails')
      .set('Authorization', `Bearer ${key}`)
      .send(validEmail)
      .expect(202);
    return (response.body as { id: string }).id;
  }

  describe('a message the user owns', () => {
    it('returns a queued message', async () => {
      const id = await sendEmail();
      const stored = await t.prisma.message.findUniqueOrThrow({ where: { id } });

      const response = await getStatus(id).expect(200);

      expect(response.body).toEqual({
        id,
        status: 'queued',
        from: TEST_EMAIL_FROM,
        to: 'recipient@example.com',
        subject: 'Welcome to Neuron',
        templateId: null,
        attempts: 0,
        providerMessageId: null,
        lastError: null,
        createdAt: stored.createdAt.toISOString(),
        sentAt: null,
        events: [
          { type: 'queued', attempt: 0, error: null, createdAt: expect.any(String) as string },
        ],
      });
    });

    it('returns the timeline of a message that was retried, oldest first', async () => {
      const id = await sendEmail();
      const start = Date.now();
      await t.prisma.messageEvent.createMany({
        data: [
          {
            messageId: id,
            type: MessageEventType.attempt_failed,
            attempt: 1,
            error: 'Error: timeout',
            createdAt: new Date(start + 60_000),
          },
          {
            messageId: id,
            type: MessageEventType.sent,
            attempt: 2,
            createdAt: new Date(start + 180_000),
          },
        ],
      });

      const body = (await getStatus(id).expect(200)).body as {
        events: { type: string; attempt: number; error: string | null }[];
      };

      expect(body.events.map(({ type, attempt, error }) => ({ type, attempt, error }))).toEqual([
        { type: 'queued', attempt: 0, error: null },
        { type: 'attempt_failed', attempt: 1, error: 'Error: timeout' },
        { type: 'sent', attempt: 2, error: null },
      ]);
    });

    it('does not return another message’s events', async () => {
      const first = await sendEmail();
      const second = await sendEmail();
      await t.prisma.messageEvent.create({
        data: { messageId: second, type: MessageEventType.sent, attempt: 1 },
      });

      const body = (await getStatus(first).expect(200)).body as { events: unknown[] };

      expect(body.events).toHaveLength(1);
    });

    it('returns the current status once the worker has sent it', async () => {
      const id = await sendEmail();
      const sentAt = new Date('2026-11-29T10:00:00.000Z');
      await t.prisma.message.update({
        where: { id },
        data: {
          status: MessageStatus.sent,
          attempts: 1,
          providerMessageId: 'resend-123',
          sentAt,
        },
      });

      const response = await getStatus(id).expect(200);

      expect(response.body).toMatchObject({
        status: 'sent',
        attempts: 1,
        providerMessageId: 'resend-123',
        sentAt: sentAt.toISOString(),
      });
    });

    it('returns the error of a failed message', async () => {
      const id = await sendEmail();
      await t.prisma.message.update({
        where: { id },
        data: { status: MessageStatus.failed, attempts: 1, lastError: 'Error: 550 No such user' },
      });

      const response = await getStatus(id).expect(200);

      expect(response.body).toMatchObject({
        status: 'failed',
        lastError: 'Error: 550 No such user',
      });
    });

    it('does not return the email body', async () => {
      const id = await sendEmail();

      const body = (await getStatus(id).expect(200)).body as Record<string, unknown>;

      expect(body).not.toHaveProperty('html');
      expect(body).not.toHaveProperty('text');
    });

    it('can be read with another of the user’s API keys', async () => {
      const id = await sendEmail();
      const otherKey = await createApiKey(t.prisma, user.id, 'second key');

      await getStatus(id, otherKey.key).expect(200);
    });

    it('can still be read after the key that sent it is revoked', async () => {
      const id = await sendEmail();
      const otherKey = await createApiKey(t.prisma, user.id, 'second key');
      await t.prisma.apiKey.update({ where: { id: apiKey.id }, data: { revokedAt: new Date() } });

      await getStatus(id, otherKey.key).expect(200);
    });
  });

  describe('a message the user cannot see', () => {
    it('returns 404 for an ID that does not exist', async () => {
      const response = await getStatus(randomUUID()).expect(404);

      expect((response.body as { message: string }).message).toBe('Message not found');
    });

    it('returns the same 404 for another user’s message', async () => {
      const otherUser = await createUser(t.prisma, { email: 'second@example.com' });
      const otherKey = await createApiKey(t.prisma, otherUser.id);
      const id = await sendEmail(otherKey.key);

      const forOther = await getStatus(id).expect(404);
      const forUnknown = await getStatus(randomUUID()).expect(404);

      expect(forOther.body).toEqual(forUnknown.body);
    });

    it.each([
      ['a word', 'not-a-uuid'],
      ['a number', '123'],
      ['a UUID with extra characters', `${randomUUID()}x`],
    ])('returns 400 for %s as the ID', async (_label, id) => {
      const response = await getStatus(id).expect(400);

      expect((response.body as { message: string }).message).toBe('Message ID must be a UUID');
    });
  });

  describe('authentication', () => {
    it('returns 401 without an API key', async () => {
      const id = await sendEmail();

      await request(t.app.getHttpServer()).get(`/v1/emails/${id}`).expect(401);
    });

    it('returns 401 for a revoked key', async () => {
      const id = await sendEmail();
      await t.prisma.apiKey.update({ where: { id: apiKey.id }, data: { revokedAt: new Date() } });

      await getStatus(id).expect(401);
    });

    it('does not accept a dashboard session instead of an API key', async () => {
      const id = await sendEmail();

      await request(t.app.getHttpServer())
        .get(`/v1/emails/${id}`)
        .set('Cookie', await sessionCookie(t.auth, user))
        .expect(401);
    });
  });
});
