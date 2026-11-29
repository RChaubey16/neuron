import { createHash } from 'node:crypto';
import { SEND_EMAIL_JOB, TEMPLATE_IDS } from '@neuron/core';
import type { User } from '@neuron/db';
import { TEMPLATES } from '@neuron/templates';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { hashSendEmailRequest } from '../src/emails/idempotency.js';
import {
  createApiKey,
  createTestApp,
  createUser,
  resetDatabase,
  resetQueue,
  resetRateLimits,
  type TestApp,
} from './support/test-app.js';
import { TEST_EMAIL_FROM } from './support/test-env.mjs';

const welcome = {
  to: 'ada@example.com',
  templateId: 'welcome',
  variables: { productName: 'Acme', name: 'Ada', actionUrl: 'https://acme.example.com/start' },
};

describe('POST /v1/emails with a template (e2e)', () => {
  let t: TestApp;
  let user: User;
  let apiKey: { id: string; key: string };

  beforeAll(async () => {
    t = await createTestApp();
  });

  beforeEach(async () => {
    await resetDatabase(t.prisma);
    await resetQueue(t.emailQueue);
    await resetRateLimits(t.redis);
    user = await createUser(t.prisma);
    apiKey = await createApiKey(t.prisma, user.id);
  });

  afterAll(async () => {
    await t.app.close();
  });

  function send(body: object, idempotencyKey?: string) {
    const req = request(t.app.getHttpServer())
      .post('/v1/emails')
      .set('Authorization', `Bearer ${apiKey.key}`);
    if (idempotencyKey) req.set('Idempotency-Key', idempotencyKey);
    return req.send(body);
  }

  async function stored(id: string) {
    return t.prisma.message.findUniqueOrThrow({ where: { id } });
  }

  describe('sending', () => {
    it.each(TEMPLATE_IDS)('renders and queues the %s template', async (templateId) => {
      const { example } = TEMPLATES[templateId];

      const response = await send({ to: 'ada@example.com', templateId, variables: example });

      expect(response.status).toBe(202);
      const { id } = response.body as { id: string };
      const message = await stored(id);
      expect(message).toMatchObject({
        templateId,
        variables: example,
        subject: TEMPLATES[templateId].subject(example as never),
        from: TEST_EMAIL_FROM,
        to: 'ada@example.com',
      });
      expect(message.html).toMatch(/^<!DOCTYPE html/);
      expect(message.html).toContain('Acme');
      expect(message.text).toContain('Acme');
      expect((await t.emailQueue.getJob(id))?.name).toBe(SEND_EMAIL_JOB);
    });

    it('puts the variables in the email', async () => {
      const { id } = (await send(welcome).expect(202)).body as { id: string };

      const message = await stored(id);
      expect(message.subject).toBe('Welcome to Acme');
      expect(message.html).toContain('Welcome to Acme, Ada!');
      expect(message.html).toContain('href="https://acme.example.com/start"');
      expect(message.text).toContain('https://acme.example.com/start');
    });

    it('uses a subject sent with the request instead of the template’s', async () => {
      const { id } = (await send({ ...welcome, subject: '  You’re in, Ada  ' }).expect(202))
        .body as { id: string };

      expect((await stored(id)).subject).toBe('You’re in, Ada');
    });

    it('stores the variables trimmed', async () => {
      const { id } = (
        await send({ ...welcome, variables: { productName: ' Acme ', name: '\tAda\n' } }).expect(
          202,
        )
      ).body as { id: string };

      expect((await stored(id)).variables).toEqual({ productName: 'Acme', name: 'Ada' });
    });

    it('escapes variables, so they cannot add HTML to the email', async () => {
      const { id } = (
        await send({
          to: 'ada@example.com',
          templateId: 'notification',
          variables: {
            productName: 'Acme',
            heading: '<img src=x onerror=alert(1)>',
            body: '<script>alert(1)</script>',
          },
        }).expect(202)
      ).body as { id: string };

      const { html } = await stored(id);
      expect(html).not.toContain('<script>');
      expect(html).not.toContain('<img src=x');
      expect(html).toContain('&lt;script&gt;');
    });

    it('returns the template in the message’s status', async () => {
      const { id } = (await send(welcome).expect(202)).body as { id: string };

      const response = await request(t.app.getHttpServer())
        .get(`/v1/emails/${id}`)
        .set('Authorization', `Bearer ${apiKey.key}`)
        .expect(200);

      expect(response.body).toMatchObject({ templateId: 'welcome', subject: 'Welcome to Acme' });
      expect(response.body).not.toHaveProperty('variables');
    });
  });

  describe('validation', () => {
    it.each([
      ['an unknown template', { ...welcome, templateId: 'invoice' }, /templateId must be one of/],
      [
        'no variables',
        { to: 'ada@example.com', templateId: 'welcome' },
        /variables must be an object/,
      ],
      ['variables as a list', { ...welcome, variables: ['Acme'] }, /variables must be an object/],
      ['variables as text', { ...welcome, variables: 'Acme' }, /variables must be an object/],
      [
        'a missing required variable',
        { ...welcome, variables: { productName: 'Acme' } },
        /variables\.name is required/,
      ],
      [
        'an unknown variable',
        { ...welcome, variables: { ...welcome.variables, coupon: 'X' } },
        /variables\.coupon is not a variable of the welcome template/,
      ],
      [
        'a javascript: URL',
        { ...welcome, variables: { ...welcome.variables, actionUrl: 'javascript:alert(1)' } },
        /variables\.actionUrl must be an http or https URL/,
      ],
      [
        'a variable that is too long',
        { ...welcome, variables: { ...welcome.variables, name: 'a'.repeat(101) } },
        /variables\.name must be at most 100 characters/,
      ],
      [
        'a number where text is expected',
        { ...welcome, variables: { ...welcome.variables, name: 42 } },
        /variables\.name must be a string/,
      ],
      [
        'minutes as text',
        {
          to: 'ada@example.com',
          templateId: 'verification-code',
          variables: { productName: 'Acme', code: '482913', expiresInMinutes: '10' },
        },
        /expiresInMinutes must be a whole number of minutes/,
      ],
      [
        'a code with spaces',
        {
          to: 'ada@example.com',
          templateId: 'verification-code',
          variables: { productName: 'Acme', code: '48 29 13' },
        },
        /variables\.code must be 4 to 12 letters or digits/,
      ],
      [
        'html with a template',
        { ...welcome, html: '<p>Hi</p>' },
        /html can't be sent with templateId/,
      ],
      ['text with a template', { ...welcome, text: 'Hi' }, /text can't be sent with templateId/],
      [
        'variables without a template',
        { to: 'ada@example.com', subject: 'Hi', html: '<p>Hi</p>', variables: { name: 'Ada' } },
        /variables can only be sent with templateId/,
      ],
      [
        'an empty subject',
        { ...welcome, subject: '  ' },
        /subject must be longer than or equal to 1/,
      ],
      [
        'a subject with a line break',
        { ...welcome, subject: 'Hi\r\nBcc: x@example.com' },
        /subject must not contain line breaks/,
      ],
      [
        'no html and no template',
        { to: 'ada@example.com', subject: 'Hi' },
        /html should not be empty/,
      ],
    ])('returns 400 for %s, and stores nothing', async (_label, body, message) => {
      const response = await send(body).expect(400);

      expect((response.body as { message: string[] }).message.join('\n')).toMatch(message);
      expect(await t.prisma.message.count()).toBe(0);
      expect(await t.emailQueue.count()).toBe(0);
    });

    it('lists every problem with the variables at once', async () => {
      const response = await send({
        ...welcome,
        variables: { name: '', actionUrl: 'ftp://acme.example.com', extra: true },
      }).expect(400);

      expect((response.body as { message: string[] }).message).toEqual([
        'variables.extra is not a variable of the welcome template',
        'variables.productName is required (Your product’s name, shown in the subject and the email)',
        'variables.name must not be empty',
        'variables.actionUrl must be an http or https URL of at most 2048 characters',
      ]);
    });

    it('does not use up the daily quota with invalid variables', async () => {
      const original = t.rateLimits.limits.emailsPerDay;
      t.rateLimits.limits.emailsPerDay = 1;
      try {
        await send({ ...welcome, variables: {} }).expect(400);
        await send(welcome).expect(202);
      } finally {
        t.rateLimits.limits.emailsPerDay = original;
      }
    });
  });

  describe('with an Idempotency-Key', () => {
    it('replays the same template request', async () => {
      const first = await send(welcome, 'signup-1').expect(202);
      const retry = await send(
        {
          variables: { actionUrl: welcome.variables.actionUrl, name: 'Ada', productName: 'Acme' },
          templateId: 'welcome',
          to: 'ada@example.com',
        },
        'signup-1',
      ).expect(202);

      expect(retry.body).toEqual(first.body);
      expect(retry.headers['idempotent-replayed']).toBe('true');
      expect(await t.prisma.message.count()).toBe(1);
    });

    it.each([
      ['a different variable', { ...welcome, variables: { ...welcome.variables, name: 'Grace' } }],
      [
        'a different template',
        {
          to: 'ada@example.com',
          templateId: 'notification',
          variables: { productName: 'Acme', heading: 'Hi', body: 'Hello' },
        },
      ],
      ['an added subject', { ...welcome, subject: 'Hi' }],
    ])('returns 422 for %s under the same key', async (_label, body) => {
      await send(welcome, 'signup-1').expect(202);

      const response = await send(body, 'signup-1');

      expect(response.status).toBe(422);
      expect(await t.prisma.message.count()).toBe(1);
    });
  });
});

describe('hashSendEmailRequest', () => {
  it('hashes a raw-HTML request exactly as before templates, so stored keys still match', () => {
    const input = { to: 'a@example.com', subject: 'Hi', html: '<p>Hi</p>', text: 'Hi' };
    const before = createHash('sha256')
      .update(JSON.stringify([input.to, input.subject, input.html, input.text]))
      .digest('hex');

    expect(hashSendEmailRequest(input)).toBe(before);
  });

  it('hashes template variables by name, in any order', () => {
    const input = { to: 'a@example.com', templateId: 'welcome' as const };

    expect(hashSendEmailRequest(input, { name: 'Ada', productName: 'Acme' })).toBe(
      hashSendEmailRequest(input, { productName: 'Acme', name: 'Ada' }),
    );
  });

  it('never hashes a template request the same as a raw one', () => {
    expect(
      hashSendEmailRequest({ to: 'a@example.com', templateId: 'welcome' }, { name: 'Ada' }),
    ).not.toBe(hashSendEmailRequest({ to: 'a@example.com', subject: 'welcome', html: 'Ada' }));
  });
});
