import { MessageStatus, type User } from '@neuron/db';
import request from 'supertest';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { EmailsService } from '../src/emails/emails.service.js';
import { hashSendEmailRequest, IDEMPOTENCY_KEY_TTL_MS } from '../src/emails/idempotency.js';
import {
  createApiKey,
  createTestApp,
  createUser,
  resetDatabase,
  resetQueue,
  type TestApp,
} from './support/test-app.js';

const validEmail = {
  to: 'recipient@example.com',
  subject: 'Welcome to Neuron',
  html: '<p>Hello!</p>',
};

const KEY = 'order-1234-welcome';

describe('POST /v1/emails with an Idempotency-Key (e2e)', () => {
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

  afterEach(() => {
    vi.restoreAllMocks();
  });

  afterAll(async () => {
    await t.app.close();
  });

  function send(body: object, idempotencyKey?: string, key = apiKey.key) {
    const req = request(t.app.getHttpServer())
      .post('/v1/emails')
      .set('Authorization', `Bearer ${key}`);
    if (idempotencyKey !== undefined) req.set('Idempotency-Key', idempotencyKey);
    return req.send(body);
  }

  async function counts(): Promise<{ messages: number; jobs: number; keys: number }> {
    return {
      messages: await t.prisma.message.count(),
      jobs: await t.emailQueue.count(),
      keys: await t.prisma.idempotencyKey.count(),
    };
  }

  describe('the first request', () => {
    it('sends the email as usual, without the replay header', async () => {
      const response = await send(validEmail, KEY).expect(202);

      expect(response.body).toEqual({ id: expect.any(String) as string, status: 'queued' });
      expect(response.headers['idempotent-replayed']).toBeUndefined();
      expect(await counts()).toEqual({ messages: 1, jobs: 1, keys: 1 });
    });

    it('remembers the key for 24 hours, with the message and a hash of the body', async () => {
      const before = Date.now();
      const { id } = (await send(validEmail, KEY).expect(202)).body as { id: string };
      const after = Date.now();

      const stored = await t.prisma.idempotencyKey.findUniqueOrThrow({
        where: { apiKeyId_key: { apiKeyId: apiKey.id, key: KEY } },
      });
      expect(stored.messageId).toBe(id);
      expect(stored.requestHash).toBe(hashSendEmailRequest(validEmail));
      expect(stored.expiresAt.getTime()).toBeGreaterThanOrEqual(before + IDEMPOTENCY_KEY_TTL_MS);
      expect(stored.expiresAt.getTime()).toBeLessThanOrEqual(after + IDEMPOTENCY_KEY_TTL_MS);
    });

    it('stores nothing extra when no key is sent', async () => {
      await send(validEmail).expect(202);

      expect(await counts()).toEqual({ messages: 1, jobs: 1, keys: 0 });
    });
  });

  describe('a retry with the same key and body', () => {
    it('returns the same message ID, marked as a replay, and sends nothing new', async () => {
      const first = await send(validEmail, KEY).expect(202);
      const retry = await send(validEmail, KEY).expect(202);

      expect(retry.body).toEqual(first.body);
      expect(retry.headers['idempotent-replayed']).toBe('true');
      expect(await counts()).toEqual({ messages: 1, jobs: 1, keys: 1 });
    });

    it('replays the original response even after the email is sent', async () => {
      const { id } = (await send(validEmail, KEY).expect(202)).body as { id: string };
      await t.prisma.message.update({ where: { id }, data: { status: MessageStatus.sent } });

      const retry = await send(validEmail, KEY).expect(202);

      expect(retry.body).toEqual({ id, status: 'queued' });
    });

    it('counts as the same body with the fields in another order or extra spaces', async () => {
      const first = await send(validEmail, KEY).expect(202);
      const retry = await send(
        { html: validEmail.html, subject: ` ${validEmail.subject} `, to: validEmail.to },
        KEY,
      ).expect(202);

      expect(retry.body).toEqual(first.body);
      expect(await counts()).toMatchObject({ messages: 1 });
    });

    it('sends one email when the same request arrives several times at once', async () => {
      const responses = await Promise.all(Array.from({ length: 5 }, () => send(validEmail, KEY)));

      expect(responses.map((r) => r.status)).toEqual([202, 202, 202, 202, 202]);
      const ids = new Set(responses.map((r) => (r.body as { id: string }).id));
      expect(ids.size).toBe(1);
      expect(responses.filter((r) => r.headers['idempotent-replayed'] === 'true')).toHaveLength(4);
      expect(await counts()).toEqual({ messages: 1, jobs: 1, keys: 1 });
    });
  });

  describe('the same key with a different body', () => {
    it('returns 422 and sends nothing', async () => {
      await send(validEmail, KEY).expect(202);

      const response = await send({ ...validEmail, subject: 'Something else' }, KEY).expect(422);

      expect((response.body as { message: string }).message).toMatch(
        /already used with a different request body/,
      );
      expect(await counts()).toEqual({ messages: 1, jobs: 1, keys: 1 });
    });

    it('returns 422 when only the text version differs', async () => {
      await send(validEmail, KEY).expect(202);

      await send({ ...validEmail, text: 'Hello!' }, KEY).expect(422);
    });

    it('returns 422 for every one of several different bodies sent at once', async () => {
      await send(validEmail, KEY).expect(202);

      const responses = await Promise.all(
        ['A', 'B', 'C'].map((subject) => send({ ...validEmail, subject }, KEY)),
      );

      expect(responses.map((r) => r.status)).toEqual([422, 422, 422]);
      expect(await counts()).toMatchObject({ messages: 1 });
    });
  });

  describe('scope of a key', () => {
    it('sends a new email for a different key', async () => {
      const first = (await send(validEmail, KEY).expect(202)).body as { id: string };
      const second = (await send(validEmail, `${KEY}-2`).expect(202)).body as { id: string };

      expect(second.id).not.toBe(first.id);
      expect(await counts()).toEqual({ messages: 2, jobs: 2, keys: 2 });
    });

    it('keeps keys separate per API key, even for the same user', async () => {
      const otherKey = await createApiKey(t.prisma, user.id, 'second key');

      const first = (await send(validEmail, KEY).expect(202)).body as { id: string };
      const second = (await send(validEmail, KEY, otherKey.key).expect(202)).body as {
        id: string;
      };

      expect(second.id).not.toBe(first.id);
      expect(await counts()).toEqual({ messages: 2, jobs: 2, keys: 2 });
    });

    it('treats keys that differ only in case as different keys', async () => {
      await send(validEmail, 'abc').expect(202);
      await send({ ...validEmail, subject: 'Other' }, 'ABC').expect(202);

      expect(await counts()).toMatchObject({ messages: 2 });
    });
  });

  describe('after 24 hours', () => {
    async function expireKey(): Promise<void> {
      await t.prisma.idempotencyKey.updateMany({
        data: { expiresAt: new Date(Date.now() - 1_000) },
      });
    }

    it('sends a new email for the same key and body', async () => {
      const first = (await send(validEmail, KEY).expect(202)).body as { id: string };
      await expireKey();

      const retry = await send(validEmail, KEY).expect(202);

      expect((retry.body as { id: string }).id).not.toBe(first.id);
      expect(retry.headers['idempotent-replayed']).toBeUndefined();
      expect(await counts()).toEqual({ messages: 2, jobs: 2, keys: 1 });
    });

    it('accepts a different body, and remembers the key for the new message', async () => {
      await send(validEmail, KEY).expect(202);
      await expireKey();

      const { id } = (await send({ ...validEmail, subject: 'New' }, KEY).expect(202)).body as {
        id: string;
      };

      const stored = await t.prisma.idempotencyKey.findUniqueOrThrow({
        where: { apiKeyId_key: { apiKeyId: apiKey.id, key: KEY } },
      });
      expect(stored.messageId).toBe(id);
      expect(stored.expiresAt.getTime()).toBeGreaterThan(Date.now());
    });
  });

  describe('when the key keeps changing hands', () => {
    it('gives up with 409 after three tries, and sends nothing', async () => {
      // claimKey is private; the cast reaches it to make every claim find the key gone.
      const service: { claimKey: () => Promise<{ kind: 'gone' }> } = t.app.get<
        EmailsService,
        { claimKey: () => Promise<{ kind: 'gone' }> }
      >(EmailsService);
      const claim = vi.spyOn(service, 'claimKey').mockResolvedValue({ kind: 'gone' });

      const response = await send(validEmail, KEY).expect(409);

      expect((response.body as { message: string }).message).toMatch(/in progress/);
      expect(claim).toHaveBeenCalledTimes(3);
      expect(await counts()).toEqual({ messages: 0, jobs: 0, keys: 0 });
    });
  });

  describe('when the queue is unavailable', () => {
    it('releases the key, so a retry with the same key sends the email', async () => {
      vi.spyOn(console, 'error').mockImplementation(() => undefined);
      vi.spyOn(t.emailQueue, 'add').mockRejectedValueOnce(new Error('Connection is closed.'));

      await send(validEmail, KEY).expect(503);
      expect(await counts()).toEqual({ messages: 1, jobs: 0, keys: 0 });

      const retry = await send(validEmail, KEY).expect(202);
      const { id } = retry.body as { id: string };

      expect(retry.headers['idempotent-replayed']).toBeUndefined();
      expect(await counts()).toEqual({ messages: 2, jobs: 1, keys: 1 });
      expect((await t.prisma.message.findUniqueOrThrow({ where: { id } })).status).toBe(
        MessageStatus.queued,
      );
    });
  });

  describe('an invalid key', () => {
    it.each([
      ['an empty key', ''],
      ['a key over 255 characters', 'k'.repeat(256)],
      ['a key with a space', 'order 1234'],
    ])('returns 400 for %s, and stores nothing', async (_label, key) => {
      const response = await send(validEmail, key).expect(400);

      expect((response.body as { message: string }).message).toMatch(/Idempotency-Key must be/);
      expect(await counts()).toEqual({ messages: 0, jobs: 0, keys: 0 });
    });

    it('checks the body before the key is used', async () => {
      await send({ ...validEmail, to: 'not-an-email' }, KEY).expect(400);

      expect(await counts()).toEqual({ messages: 0, jobs: 0, keys: 0 });
      await send(validEmail, KEY).expect(202);
    });
  });
});
