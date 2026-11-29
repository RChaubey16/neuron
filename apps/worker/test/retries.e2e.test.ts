import { SEND_EMAIL_JOB } from '@neuron/core';
import { MessageEventType, MessageStatus } from '@neuron/db';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { DeliveryError } from '../src/channels/delivery-error.js';
import {
  createMessage,
  createTestWorker,
  FakeEmailProvider,
  resetState,
  type TestWorker,
  waitForJob,
} from './support/test-worker.js';

/** Three attempts, 10 ms apart, so a retry test takes milliseconds rather than minutes. */
const FAST_RETRIES = { attempts: 3, backoff: { type: 'fixed', delay: 10 } } as const;

/**
 * Retries through the real queue: BullMQ runs each attempt, the worker records
 * it, and the job ends completed or in BullMQ's failed set. Needs `pnpm infra:up`.
 */
describe('Retries (e2e: Redis, Postgres, fake provider)', () => {
  const provider = new FakeEmailProvider();
  let t: TestWorker;

  beforeAll(async () => {
    t = await createTestWorker(provider);
  });

  beforeEach(async () => {
    await resetState(t);
    provider.send.mockReset();
    provider.send.mockImplementation((email) =>
      Promise.resolve({ providerMessageId: `fake-${email.messageId}` }),
    );
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
  });

  afterAll(async () => {
    await t.module.close();
  });

  async function queue(messageId: string, opts: object = FAST_RETRIES): Promise<void> {
    await t.queue.add(SEND_EMAIL_JOB, { messageId }, { jobId: messageId, ...opts });
  }

  async function timeline(messageId: string): Promise<[string, number][]> {
    const rows = await t.prisma.messageEvent.findMany({
      where: { messageId },
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
    });
    return rows.map((row) => [row.type, row.attempt]);
  }

  it('retries a temporary failure and sends on a later attempt', async () => {
    const message = await createMessage(t.prisma);
    provider.send
      .mockRejectedValueOnce(new Error('connection reset'))
      .mockRejectedValueOnce(new DeliveryError('451 try again later', false));

    await queue(message.id);

    expect(await waitForJob(t.queue, message.id)).toBe('completed');
    expect(provider.send).toHaveBeenCalledTimes(3);
    const stored = await t.prisma.message.findUniqueOrThrow({ where: { id: message.id } });
    expect(stored).toMatchObject({
      status: MessageStatus.sent,
      attempts: 3,
      lastError: null,
      providerMessageId: `fake-${message.id}`,
    });
    expect(await timeline(message.id)).toEqual([
      [MessageEventType.attempt_failed, 1],
      [MessageEventType.attempt_failed, 2],
      [MessageEventType.sent, 3],
    ]);
  });

  it('marks the message failed and dead-letters the job when every attempt fails', async () => {
    const message = await createMessage(t.prisma);
    provider.send.mockRejectedValue(new Error('connection reset'));

    await queue(message.id);

    expect(await waitForJob(t.queue, message.id)).toBe('failed');
    expect(provider.send).toHaveBeenCalledTimes(3);
    const job = await t.queue.getJob(message.id);
    expect(job?.attemptsMade).toBe(3);
    expect(job?.failedReason).toBe('Error: connection reset');
    const stored = await t.prisma.message.findUniqueOrThrow({ where: { id: message.id } });
    expect(stored).toMatchObject({
      status: MessageStatus.failed,
      attempts: 3,
      lastError: 'Error: connection reset',
    });
    expect(await timeline(message.id)).toEqual([
      [MessageEventType.attempt_failed, 1],
      [MessageEventType.attempt_failed, 2],
      [MessageEventType.failed, 3],
    ]);
  });

  it('stops at the first attempt for a permanent error', async () => {
    const message = await createMessage(t.prisma);
    provider.send.mockRejectedValue(new DeliveryError('550 No such user', true));

    await queue(message.id);

    expect(await waitForJob(t.queue, message.id)).toBe('failed');
    expect(provider.send).toHaveBeenCalledTimes(1);
    expect((await t.queue.getJob(message.id))?.attemptsMade).toBe(1);
    expect((await t.prisma.message.findUniqueOrThrow({ where: { id: message.id } })).status).toBe(
      MessageStatus.failed,
    );
    expect(await timeline(message.id)).toEqual([[MessageEventType.failed, 1]]);
  });

  it('tries a job queued without a retry policy once', async () => {
    const message = await createMessage(t.prisma);
    provider.send.mockRejectedValue(new Error('connection reset'));

    await queue(message.id, {});

    expect(await waitForJob(t.queue, message.id)).toBe('failed');
    expect(provider.send).toHaveBeenCalledTimes(1);
    expect(await timeline(message.id)).toEqual([[MessageEventType.failed, 1]]);
  });
});
