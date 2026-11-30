import { randomUUID } from 'node:crypto';
import { MessageEventType, MessageStatus } from '@neuron/db';
import { Logger } from '@nestjs/common';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { DeliveryError } from '../src/channels/delivery-error.js';
import { MESSAGE_ID_HEADER } from '../src/email/email-provider.js';
import { MessageSender } from '../src/messages/message-sender.service.js';
import {
  createMessage,
  createTestWorker,
  FakeEmailProvider,
  resetState,
  type TestWorker,
} from './support/test-worker.js';

const NOT_LAST = { lastAttempt: false };
const LAST = { lastAttempt: true };

describe('MessageSender (e2e, real database, fake provider)', () => {
  const provider = new FakeEmailProvider();
  let t: TestWorker;
  let sender: MessageSender;

  beforeAll(async () => {
    t = await createTestWorker(provider);
    // deliver() is called directly; no jobs are queued, so the BullMQ worker stays idle.
    sender = t.module.get(MessageSender);
  });

  beforeEach(async () => {
    await resetState(t);
    provider.send.mockReset();
    provider.send.mockImplementation((email) =>
      Promise.resolve({ providerMessageId: `fake-${email.messageId}` }),
    );
  });

  afterAll(async () => {
    await t.module.close();
  });

  async function events(messageId: string) {
    return t.prisma.messageEvent.findMany({
      where: { messageId },
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
      select: { type: true, attempt: true, error: true },
    });
  }

  describe('a successful attempt', () => {
    it('sends a queued message and records it as sent', async () => {
      const message = await createMessage(t.prisma);

      const outcome = await sender.deliver(message.id, NOT_LAST);

      expect(outcome).toEqual({
        result: 'sent',
        attempt: 1,
        providerMessageId: `fake-${message.id}`,
      });
      expect(provider.send).toHaveBeenCalledWith({
        messageId: message.id,
        from: message.from,
        to: message.to,
        subject: message.subject,
        html: message.html,
        text: message.text,
      });
      const stored = await t.prisma.message.findUniqueOrThrow({ where: { id: message.id } });
      expect(stored.status).toBe(MessageStatus.sent);
      expect(stored.attempts).toBe(1);
      expect(stored.providerMessageId).toBe(`fake-${message.id}`);
      expect(stored.sentAt).toBeInstanceOf(Date);
      expect(stored.lastError).toBeNull();
    });

    it('records a sent event for the attempt', async () => {
      const message = await createMessage(t.prisma);

      await sender.deliver(message.id, NOT_LAST);

      expect(await events(message.id)).toEqual([
        { type: MessageEventType.sent, attempt: 1, error: null },
      ]);
    });

    it('passes a null text through when the message has none', async () => {
      const message = await createMessage(t.prisma, { text: null });

      await sender.deliver(message.id, NOT_LAST);

      expect(provider.send.mock.calls[0]?.[0].text).toBeNull();
    });

    it('sends a message left in sending by an earlier attempt, counting the attempt', async () => {
      const message = await createMessage(t.prisma, {
        status: MessageStatus.sending,
        attempts: 1,
        lastError: 'Error: connection reset',
      });

      const outcome = await sender.deliver(message.id, NOT_LAST);

      expect(outcome).toMatchObject({ result: 'sent', attempt: 2 });
      const stored = await t.prisma.message.findUniqueOrThrow({ where: { id: message.id } });
      expect(stored.status).toBe(MessageStatus.sent);
      expect(stored.attempts).toBe(2);
      expect(stored.lastError).toBeNull();
    });
  });

  describe('a failed attempt that can be retried', () => {
    it('keeps the message sending, with the error, and says to retry', async () => {
      const message = await createMessage(t.prisma);
      const thrown = new Error('connection reset');
      provider.send.mockRejectedValueOnce(thrown);

      const outcome = await sender.deliver(message.id, NOT_LAST);

      expect(outcome).toEqual({
        result: 'retrying',
        attempt: 1,
        error: 'Error: connection reset',
        cause: thrown,
      });
      const stored = await t.prisma.message.findUniqueOrThrow({ where: { id: message.id } });
      expect(stored.status).toBe(MessageStatus.sending);
      expect(stored.attempts).toBe(1);
      expect(stored.lastError).toBe('Error: connection reset');
      expect(stored.sentAt).toBeNull();
    });

    it('records an attempt_failed event with the error', async () => {
      const message = await createMessage(t.prisma);
      provider.send.mockRejectedValueOnce(new DeliveryError('451 try again later', false));

      await sender.deliver(message.id, NOT_LAST);

      expect(await events(message.id)).toEqual([
        {
          type: MessageEventType.attempt_failed,
          attempt: 1,
          error: 'DeliveryError: 451 try again later',
        },
      ]);
    });

    it('sends on a later attempt, with one event per attempt', async () => {
      const message = await createMessage(t.prisma);
      provider.send
        .mockRejectedValueOnce(new Error('timeout'))
        .mockRejectedValueOnce(new Error('timeout'));

      await sender.deliver(message.id, NOT_LAST);
      await sender.deliver(message.id, NOT_LAST);
      const outcome = await sender.deliver(message.id, NOT_LAST);

      expect(outcome).toMatchObject({ result: 'sent', attempt: 3 });
      expect((await events(message.id)).map((e) => [e.type, e.attempt])).toEqual([
        [MessageEventType.attempt_failed, 1],
        [MessageEventType.attempt_failed, 2],
        [MessageEventType.sent, 3],
      ]);
      const stored = await t.prisma.message.findUniqueOrThrow({ where: { id: message.id } });
      expect(stored).toMatchObject({ status: MessageStatus.sent, attempts: 3, lastError: null });
    });
  });

  describe('a failed attempt that ends the message', () => {
    it('marks the message failed on the last attempt', async () => {
      const message = await createMessage(t.prisma, { status: MessageStatus.sending, attempts: 4 });
      const thrown = new Error('timeout');
      provider.send.mockRejectedValueOnce(thrown);

      const outcome = await sender.deliver(message.id, LAST);

      expect(outcome).toEqual({
        result: 'failed',
        attempt: 5,
        error: 'Error: timeout',
        permanent: false,
        cause: thrown,
      });
      const stored = await t.prisma.message.findUniqueOrThrow({ where: { id: message.id } });
      expect(stored.status).toBe(MessageStatus.failed);
      expect(stored.lastError).toBe('Error: timeout');
      expect(await events(message.id)).toEqual([
        { type: MessageEventType.failed, attempt: 5, error: 'Error: timeout' },
      ]);
    });

    it('marks the message failed at once for a permanent error, even with attempts left', async () => {
      const message = await createMessage(t.prisma);
      const thrown = new DeliveryError('550 No such user', true);
      provider.send.mockRejectedValueOnce(thrown);

      const outcome = await sender.deliver(message.id, NOT_LAST);

      expect(outcome).toEqual({
        result: 'failed',
        attempt: 1,
        error: 'DeliveryError: 550 No such user',
        permanent: true,
        cause: thrown,
      });
      const stored = await t.prisma.message.findUniqueOrThrow({ where: { id: message.id } });
      expect(stored.status).toBe(MessageStatus.failed);
      expect(stored.sentAt).toBeNull();
      expect(stored.providerMessageId).toBeNull();
      expect(await events(message.id)).toEqual([
        { type: MessageEventType.failed, attempt: 1, error: 'DeliveryError: 550 No such user' },
      ]);
    });

    it('does not send a message again once it has failed', async () => {
      const message = await createMessage(t.prisma);
      provider.send.mockRejectedValueOnce(new DeliveryError('550 No such user', true));
      await sender.deliver(message.id, NOT_LAST);

      const second = await sender.deliver(message.id, NOT_LAST);

      expect(second).toEqual({
        result: 'skipped',
        reason: 'not_sendable',
        status: MessageStatus.failed,
      });
      expect(provider.send).toHaveBeenCalledTimes(1);
      expect(await events(message.id)).toHaveLength(1);
    });
  });

  describe('a message changed by something else mid-send', () => {
    it('reports it sent, but leaves the other change and adds no event', async () => {
      const message = await createMessage(t.prisma);
      provider.send.mockImplementation(async (email) => {
        // Something else (e.g. an operator) marks it failed while the provider is sending.
        await t.prisma.message.update({
          where: { id: message.id },
          data: { status: MessageStatus.failed, lastError: 'cancelled' },
        });
        return { providerMessageId: `fake-${email.messageId}` };
      });
      const warn = vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);

      const outcome = await sender.deliver(message.id, NOT_LAST);

      expect(outcome).toMatchObject({ result: 'sent', attempt: 1 });
      const stored = await t.prisma.message.findUniqueOrThrow({ where: { id: message.id } });
      expect(stored).toMatchObject({ status: MessageStatus.failed, lastError: 'cancelled' });
      expect(await events(message.id)).toEqual([]);
      expect(warn).toHaveBeenCalledWith(
        `Message ${message.id} was sent but its status had already changed`,
      );
      warn.mockRestore();
    });
  });

  describe('a message that cannot be sent', () => {
    it.each([MessageStatus.failed, MessageStatus.sent])(
      'skips a message that is already %s, without sending, changing it or adding an event',
      async (status) => {
        const message = await createMessage(t.prisma, { status, lastError: 'earlier' });

        const outcome = await sender.deliver(message.id, NOT_LAST);

        expect(outcome).toEqual({ result: 'skipped', reason: 'not_sendable', status });
        expect(provider.send).not.toHaveBeenCalled();
        const stored = await t.prisma.message.findUniqueOrThrow({ where: { id: message.id } });
        expect(stored).toEqual(message);
        expect(await events(message.id)).toEqual([]);
      },
    );

    it('skips a message that no longer exists', async () => {
      const outcome = await sender.deliver(randomUUID(), NOT_LAST);

      expect(outcome).toEqual({ result: 'skipped', reason: 'not_found' });
      expect(provider.send).not.toHaveBeenCalled();
    });
  });

  it('uses the header name the providers send', () => {
    expect(MESSAGE_ID_HEADER).toBe('X-Neuron-Message-Id');
  });
});
