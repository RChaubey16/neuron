import type { User } from '@neuron/db';
import { Logger } from '@nestjs/common';
import request from 'supertest';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  RATE_LIMIT_KEY_PREFIX,
  type RateLimits,
  secondsUntilNextUtcDay,
} from '../src/rate-limit/rate-limit.service.js';
import {
  createApiKey,
  createTestApp,
  createUser,
  resetDatabase,
  resetQueue,
  resetRateLimits,
  type TestApp,
} from './support/test-app.js';

const validEmail = {
  to: 'recipient@example.com',
  subject: 'Welcome to Neuron',
  html: '<p>Hello!</p>',
};

/** Small limits, so each one can be reached in a few requests. */
const TEST_LIMITS: RateLimits = {
  apiKeyPerMinute: 3,
  emailsPerDay: 2,
  ipPerMinute: 8,
  failedAuthPerMinute: 2,
};

const INVALID_KEY = `nrn_${'x'.repeat(43)}`;

describe('Rate limits (e2e, real Redis)', () => {
  let t: TestApp;
  let original: RateLimits;
  let user: User;
  let apiKey: { id: string; key: string };

  beforeAll(async () => {
    t = await createTestApp();
    original = { ...t.rateLimits.limits };
  });

  beforeEach(async () => {
    await resetDatabase(t.prisma);
    await resetQueue(t.emailQueue);
    await resetRateLimits(t.redis);
    Object.assign(t.rateLimits.limits, TEST_LIMITS);
    user = await createUser(t.prisma);
    apiKey = await createApiKey(t.prisma, user.id);
  });

  afterEach(() => {
    Object.assign(t.rateLimits.limits, original);
    t.app.set('trust proxy', 0);
    vi.restoreAllMocks();
  });

  afterAll(async () => {
    await t.app.close();
  });

  const server = () => t.app.getHttpServer();

  function me(key = apiKey.key) {
    return request(server()).get('/v1/me').set('Authorization', `Bearer ${key}`);
  }

  function send(body: object = validEmail, key = apiKey.key, idempotencyKey?: string) {
    const req = request(server()).post('/v1/emails').set('Authorization', `Bearer ${key}`);
    if (idempotencyKey) req.set('Idempotency-Key', idempotencyKey);
    return req.send(body);
  }

  /**
   * Moves every entry of the sliding windows matching a pattern back in time,
   * as if `ms` had passed. A pattern, because the client IP in a key depends on
   * the machine (`127.0.0.1` or `::ffff:127.0.0.1`).
   */
  async function age(pattern: string, ms: number): Promise<void> {
    const keys = await t.redis.keys(`${RATE_LIMIT_KEY_PREFIX}${pattern}`);
    expect(keys.length).toBeGreaterThan(0);
    for (const key of keys) {
      const members = await t.redis.zrange(key, 0, -1);
      for (const member of members) await t.redis.zincrby(key, -ms, member);
    }
  }

  function expectTooManyRequests(response: request.Response, limit: number): void {
    expect(response.status).toBe(429);
    expect(response.headers['ratelimit-limit']).toBe(String(limit));
    expect(response.headers['ratelimit-remaining']).toBe('0');
    const retryAfter = Number(response.headers['retry-after']);
    expect(retryAfter).toBeGreaterThanOrEqual(1);
    expect(response.headers['ratelimit-reset']).toBe(String(retryAfter));
    expect((response.body as { message: string }).message).toMatch(/^Too many .+ Try again in/);
  }

  describe('per API key', () => {
    it('sends the RateLimit headers on successful responses, counting down', async () => {
      const remaining: string[] = [];
      for (let i = 0; i < 3; i++) {
        const response = await me().expect(200);
        expect(response.headers['ratelimit-limit']).toBe('3');
        expect(Number(response.headers['ratelimit-reset'])).toBeLessThanOrEqual(60);
        remaining.push(response.headers['ratelimit-remaining'] as string);
      }

      expect(remaining).toEqual(['2', '1', '0']);
    });

    it('refuses the request over the limit with 429 and Retry-After', async () => {
      for (let i = 0; i < 3; i++) await me().expect(200);

      const response = await me();

      expectTooManyRequests(response, 3);
      expect(Number(response.headers['retry-after'])).toBeLessThanOrEqual(60);
      expect((response.body as { message: string }).message).toMatch(/for this API key/);
    });

    it('counts every API-key route, and sends no email once refused', async () => {
      const { id } = (await send().expect(202)).body as { id: string };
      await request(server())
        .get(`/v1/emails/${id}`)
        .set('Authorization', `Bearer ${apiKey.key}`)
        .expect(200);
      await me().expect(200);

      expect((await send()).status).toBe(429);
      expect(await t.prisma.message.count()).toBe(1);
    });

    it('limits each key separately, even for the same user', async () => {
      const other = await createApiKey(t.prisma, user.id, 'second key');
      for (let i = 0; i < 3; i++) await me().expect(200);

      await me(other.key).expect(200);
    });

    it('lets requests through again as the window slides', async () => {
      for (let i = 0; i < 3; i++) await me().expect(200);
      expect((await me()).status).toBe(429);

      await age(`key:${apiKey.id}`, 61_000);

      await me().expect(200);
    });
  });

  describe('failed authentication per IP', () => {
    it('refuses an IP that sent too many invalid keys, even with a valid key', async () => {
      await me(INVALID_KEY).expect(401);
      await me(INVALID_KEY).expect(401);

      const response = await me();

      expectTooManyRequests(response, 2);
      expect((response.body as { message: string }).message).toMatch(/invalid API key/);
    });

    it('does not count requests without a key', async () => {
      for (let i = 0; i < 4; i++) {
        await request(server()).get('/v1/me').expect(401);
      }

      await me().expect(200);
    });

    it('does not count valid keys', async () => {
      await me().expect(200);
      await me(INVALID_KEY).expect(401);
      await me().expect(200);

      await me(INVALID_KEY).expect(401);
    });

    it('counts revoked keys as invalid', async () => {
      await t.prisma.apiKey.update({ where: { id: apiKey.id }, data: { revokedAt: new Date() } });
      await me().expect(401);
      await me().expect(401);

      expect((await me()).status).toBe(429);
    });

    it('lets the IP try again once the failures leave the window', async () => {
      await me(INVALID_KEY).expect(401);
      await me(INVALID_KEY).expect(401);
      expect((await me()).status).toBe(429);

      await age('auth-fail:*', 61_000);

      await me().expect(200);
    });
  });

  describe('per IP', () => {
    it('limits every route by IP, signed in or not', async () => {
      for (let i = 0; i < 8; i++) {
        await request(server()).get('/auth/me').expect(401);
      }

      const response = await request(server()).get('/auth/me');

      expectTooManyRequests(response, 8);
      expect((response.body as { message: string }).message).toMatch(/from this IP address/);
    });

    it('sends the per-IP headers on routes without an API key', async () => {
      const response = await request(server()).get('/auth/me').expect(401);

      expect(response.headers['ratelimit-limit']).toBe('8');
      expect(response.headers['ratelimit-remaining']).toBe('7');
    });

    it('never limits the health check', async () => {
      for (let i = 0; i < 12; i++) {
        const response = await request(server()).get('/health').expect(200);
        expect(response.headers['ratelimit-limit']).toBeUndefined();
      }
    });

    it('ignores X-Forwarded-For unless a proxy is trusted', async () => {
      for (let i = 0; i < 8; i++) {
        await request(server())
          .get('/auth/me')
          .set('X-Forwarded-For', `203.0.113.${i}`)
          .expect(401);
      }

      expect(
        (await request(server()).get('/auth/me').set('X-Forwarded-For', '198.51.100.1')).status,
      ).toBe(429);
    });

    it('limits each client separately behind a trusted proxy', async () => {
      t.app.set('trust proxy', 1);
      for (let i = 0; i < 8; i++) {
        await request(server()).get('/auth/me').set('X-Forwarded-For', '203.0.113.7').expect(401);
      }

      expect(
        (await request(server()).get('/auth/me').set('X-Forwarded-For', '203.0.113.7')).status,
      ).toBe(429);
      await request(server()).get('/auth/me').set('X-Forwarded-For', '198.51.100.1').expect(401);
    });
  });

  describe('emails per user per day', () => {
    it('refuses the email over the daily limit, until midnight UTC', async () => {
      t.rateLimits.limits.apiKeyPerMinute = 100;
      await send().expect(202);
      await send().expect(202);

      const response = await send();

      expectTooManyRequests(response, 2);
      expect((response.body as { message: string }).message).toMatch(/emails today/);
      const untilMidnight = secondsUntilNextUtcDay(new Date());
      expect(Math.abs(Number(response.headers['retry-after']) - untilMidnight)).toBeLessThanOrEqual(
        5,
      );
      expect(await t.prisma.message.count()).toBe(2);
      expect(await t.emailQueue.count()).toBe(2);
    });

    it('counts all of a user’s keys together', async () => {
      const other = await createApiKey(t.prisma, user.id, 'second key');
      await send().expect(202);
      await send(validEmail, other.key).expect(202);

      expect((await send(validEmail, other.key)).status).toBe(429);
    });

    it('counts each user separately', async () => {
      await send().expect(202);
      await send().expect(202);
      const otherUser = await createUser(t.prisma, { email: 'second@example.com' });
      const otherKey = await createApiKey(t.prisma, otherUser.id);

      await send(validEmail, otherKey.key).expect(202);
    });

    it('does not count replays of an Idempotency-Key', async () => {
      t.rateLimits.limits.apiKeyPerMinute = 100;
      await send(validEmail, apiKey.key, 'order-1').expect(202);
      await send(validEmail, apiKey.key, 'order-1').expect(202);
      await send(validEmail, apiKey.key, 'order-1').expect(202);

      await send(validEmail, apiKey.key, 'order-2').expect(202);
      expect(await t.prisma.message.count()).toBe(2);
    });

    it('still answers a replay once the daily limit is reached', async () => {
      const first = await send(validEmail, apiKey.key, 'order-1').expect(202);
      await send().expect(202);

      const replay = await send(validEmail, apiKey.key, 'order-1').expect(202);

      expect(replay.body).toEqual(first.body);
      expect(replay.headers['idempotent-replayed']).toBe('true');
      expect((await send(validEmail, apiKey.key, 'order-2')).status).toBe(429);
    });

    it('does not count a request refused with 422', async () => {
      t.rateLimits.limits.apiKeyPerMinute = 100;
      await send(validEmail, apiKey.key, 'order-1').expect(202);
      await send({ ...validEmail, subject: 'Other' }, apiKey.key, 'order-1').expect(422);

      await send().expect(202);
    });

    it('gives the email back when the queue is unavailable', async () => {
      vi.spyOn(console, 'error').mockImplementation(() => undefined);
      vi.spyOn(t.emailQueue, 'add').mockRejectedValueOnce(new Error('Connection is closed.'));
      await send().expect(503);

      await send().expect(202);
      await send().expect(202);
    });
  });

  describe('when giving an email back fails', () => {
    it('still answers the request, and logs the failure', async () => {
      vi.spyOn(console, 'error').mockImplementation(() => undefined);
      vi.spyOn(t.emailQueue, 'add').mockRejectedValueOnce(new Error('Connection is closed.'));
      const evaluate = t.redis.eval.bind(t.redis);
      vi.spyOn(t.redis, 'eval').mockImplementation(((script: string, ...args: unknown[]) =>
        script.includes("redis.call('GET'")
          ? Promise.reject(new Error('Connection is closed.'))
          : (evaluate as (...a: unknown[]) => Promise<unknown>)(
              script,
              ...args,
            )) as typeof t.redis.eval);
      const log = vi.spyOn(Logger.prototype, 'error');

      await send().expect(503);

      expect(log).toHaveBeenCalledWith(
        'Could not give an email back to the daily limit',
        expect.objectContaining({ message: 'Connection is closed.' }),
      );
    });
  });

  describe('when Redis cannot be reached', () => {
    it('lets requests through without RateLimit headers', async () => {
      vi.spyOn(console, 'error').mockImplementation(() => undefined);
      vi.spyOn(t.redis, 'eval').mockRejectedValue(new Error('Connection is closed.'));

      for (let i = 0; i < 5; i++) {
        const response = await send().expect(202);
        expect(response.headers['ratelimit-limit']).toBeUndefined();
      }
      expect(await t.prisma.message.count()).toBe(5);
    });
  });
});

describe('secondsUntilNextUtcDay', () => {
  it('counts the seconds to the next 00:00 UTC', () => {
    expect(secondsUntilNextUtcDay(new Date('2026-11-29T23:59:00.000Z'))).toBe(60);
    expect(secondsUntilNextUtcDay(new Date('2026-11-29T00:00:00.000Z'))).toBe(86_400);
    expect(secondsUntilNextUtcDay(new Date('2026-12-31T12:00:00.000Z'))).toBe(43_200);
  });

  it('is never 0', () => {
    expect(secondsUntilNextUtcDay(new Date('2026-11-29T23:59:59.999Z'))).toBe(1);
  });
});
