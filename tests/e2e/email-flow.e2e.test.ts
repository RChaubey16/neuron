import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { REJECTED_PREFIX } from './support/fake-smtp.js';
import {
  createUserWithKey,
  EMAIL_FROM,
  sessionCookie,
  type System,
  startSystem,
} from './support/system.js';

/**
 * The whole system, as it runs in production: the built API and worker as
 * separate processes, sharing Postgres and Redis, delivering over real SMTP
 * (to a fake server in this process). Everything is driven over HTTP.
 * Needs `pnpm infra:up` and a build (`pnpm build`).
 */

interface StatusBody {
  id: string;
  status: string;
  subject: string;
  templateId: string | null;
  attempts: number;
  lastError: string | null;
  events: { type: string; attempt: number; error: string | null }[];
}

let system: System;
let userId: string;
let apiKey: string;

beforeAll(async () => {
  system = await startSystem();
  ({ userId, key: apiKey } = await createUserWithKey(system.prisma));
});

afterAll(async () => {
  await system?.stop();
});

/**
 * Calls the API with an API key.
 *
 * @param path - The path, e.g. `/v1/emails` (string).
 * @param init - Method, JSON body and extra headers (optional).
 * @returns Promise<Response> - The response.
 */
function call(
  path: string,
  init: { method?: string; body?: unknown; headers?: Record<string, string>; key?: string } = {},
): Promise<Response> {
  return fetch(`${system.apiUrl}${path}`, {
    method: init.method ?? (init.body === undefined ? 'GET' : 'POST'),
    headers: {
      Authorization: `Bearer ${init.key ?? apiKey}`,
      ...(init.body === undefined ? {} : { 'Content-Type': 'application/json' }),
      ...init.headers,
    },
    body: init.body === undefined ? undefined : JSON.stringify(init.body),
  });
}

/**
 * Sends an email and returns its message ID, checking it was accepted.
 *
 * @param body - The request body (object).
 * @param headers - Extra headers, e.g. Idempotency-Key (Record<string, string>, optional).
 * @returns Promise<string> - The message ID.
 */
async function send(body: object, headers: Record<string, string> = {}): Promise<string> {
  const response = await call('/v1/emails', { body, headers });
  expect(response.status).toBe(202);
  return ((await response.json()) as { id: string }).id;
}

/**
 * Polls the status endpoint until the message is sent or failed.
 *
 * @param id - The message ID (string).
 * @returns Promise<StatusBody> - The message's final status.
 */
async function waitUntilDone(id: string): Promise<StatusBody> {
  const deadline = Date.now() + 15_000;
  for (;;) {
    const body = (await (await call(`/v1/emails/${id}`)).json()) as StatusBody;
    if (body.status === 'sent' || body.status === 'failed') return body;
    if (Date.now() > deadline) {
      throw new Error(`Message ${id} still ${body.status}:\n${system.logs.join('\n')}`);
    }
    await new Promise((done) => setTimeout(done, 100));
  }
}

/**
 * Finds the email the fake SMTP server received for a message.
 *
 * @param id - The message ID, sent in the X-Neuron-Message-Id header (string).
 * @returns The captured emails with that ID.
 */
function receivedFor(id: string) {
  return system.smtp.received.filter((email) => email.headers['x-neuron-message-id'] === id);
}

describe('sending an email end to end', () => {
  it('accepts raw HTML, delivers it over SMTP and reports it sent', async () => {
    const id = await send({
      to: 'ada@example.com',
      subject: 'End to end',
      html: '<p>Hello from the e2e test</p>',
      text: 'Hello from the e2e test',
    });

    const status = await waitUntilDone(id);

    expect(status).toMatchObject({ status: 'sent', attempts: 1, lastError: null });
    expect(status.events.map((e) => [e.type, e.attempt])).toEqual([
      ['queued', 0],
      ['sent', 1],
    ]);
    const [email] = receivedFor(id);
    expect(email?.to).toEqual(['ada@example.com']);
    expect(email?.headers['subject']).toBe('End to end');
    expect(email?.headers['from']).toContain('noreply@neuron.test');
    expect(email?.body).toContain('Hello from the e2e test');
  });

  it('builds a template, delivers it and records which template it was', async () => {
    const id = await send({
      to: 'grace@example.com',
      templateId: 'verification-code',
      variables: { productName: 'Acme', code: '482913', expiresInMinutes: 10 },
    });

    const status = await waitUntilDone(id);

    expect(status).toMatchObject({
      status: 'sent',
      templateId: 'verification-code',
      subject: 'Your Acme verification code',
    });
    const [email] = receivedFor(id);
    expect(email?.headers['subject']).toBe('Your Acme verification code');
    expect(email?.body).toContain('482913');
  });

  it('fails at once when the SMTP server refuses the recipient for good', async () => {
    const id = await send({
      to: `${REJECTED_PREFIX}-nobody@example.com`,
      subject: 'Will bounce',
      html: '<p>Nobody home</p>',
    });

    const status = await waitUntilDone(id);

    expect(status.status).toBe('failed');
    expect(status.attempts).toBe(1);
    expect(status.lastError).toMatch(/550 5\.1\.1 No such user/);
    expect(status.events.map((e) => [e.type, e.attempt])).toEqual([
      ['queued', 0],
      ['failed', 1],
    ]);
    expect(receivedFor(id)).toEqual([]);
  });

  it('sends one email for retried requests with the same Idempotency-Key', async () => {
    const body = { to: 'linus@example.com', subject: 'Once only', html: '<p>Once</p>' };
    const headers = { 'Idempotency-Key': 'e2e-once-only' };

    const first = await send(body, headers);
    const retries = await Promise.all([send(body, headers), send(body, headers)]);
    await waitUntilDone(first);

    expect(retries).toEqual([first, first]);
    expect(receivedFor(first)).toHaveLength(1);
  });

  it('sends RateLimit headers with every API-key response', async () => {
    const response = await call('/v1/me');

    expect(response.status).toBe(200);
    expect(Number(response.headers.get('ratelimit-limit'))).toBeGreaterThan(0);
    expect(response.headers.get('ratelimit-remaining')).not.toBeNull();
  });
});

describe('the dashboard’s view of the same system', () => {
  it('creates a key with a session, sends with it, and finds the email in the log', async () => {
    const cookie = sessionCookie(userId);

    const forged = await fetch(`${system.apiUrl}/api-keys`, {
      method: 'POST',
      headers: { Cookie: cookie, 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: 'forged' }),
    });
    expect(forged.status).toBe(403);

    const created = await fetch(`${system.apiUrl}/api-keys`, {
      method: 'POST',
      headers: { Cookie: cookie, 'Content-Type': 'application/json', 'X-Neuron-Dashboard': '1' },
      body: JSON.stringify({ name: 'made in the dashboard' }),
    });
    expect(created.status).toBe(201);
    const { id: keyId, key } = (await created.json()) as { id: string; key: string };

    const sent = await call('/v1/emails', {
      key,
      body: { to: 'margaret@example.com', subject: 'From a dashboard key', html: '<p>Hi</p>' },
    });
    expect(sent.status).toBe(202);
    const { id } = (await sent.json()) as { id: string };
    await waitUntilDone(id);

    const log = (await (
      await fetch(`${system.apiUrl}/messages?limit=100`, { headers: { Cookie: cookie } })
    ).json()) as { messages: { id: string; apiKey: { name: string } }[] };
    expect(log.messages.find((m) => m.id === id)?.apiKey.name).toBe('made in the dashboard');

    const detail = (await (
      await fetch(`${system.apiUrl}/messages/${id}`, { headers: { Cookie: cookie } })
    ).json()) as { html: string; from: string; events: { type: string }[] };
    expect(detail.html).toBe('<p>Hi</p>');
    expect(detail.from).toBe(EMAIL_FROM);
    expect(detail.events.map((e) => e.type)).toEqual(['queued', 'sent']);

    const revoked = await fetch(`${system.apiUrl}/api-keys/${keyId}`, {
      method: 'DELETE',
      headers: { Cookie: cookie, 'X-Neuron-Dashboard': '1' },
    });
    expect(revoked.status).toBe(204);
    expect((await call('/v1/me', { key })).status).toBe(401);
  });
});
