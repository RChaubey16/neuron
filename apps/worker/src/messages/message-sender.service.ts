import { Injectable, Logger } from '@nestjs/common';
import { MessageEventType, MessageStatus, Prisma } from '@neuron/db';
import { errorMessage, isPermanentFailure } from '../channels/delivery-error.js';
import { EmailChannel } from '../email/email.channel.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { toError } from '../common/logging.js';

/** Statuses a message can be sent from. `sending` covers retries and interrupted attempts. */
const SENDABLE: MessageStatus[] = [MessageStatus.queued, MessageStatus.sending];

/** lastError is for people reading the dashboard; cap it so a huge error can't bloat the row. */
const MAX_ERROR_LENGTH = 1_000;

export type DeliveryOutcome =
  | { result: 'sent'; attempt: number; providerMessageId: string }
  /** The attempt failed; the message stays `sending` and the job should be retried. */
  | { result: 'retrying'; attempt: number; error: string; cause: Error }
  /** The message is now `failed`: the error was permanent, or this was the last attempt. */
  | { result: 'failed'; attempt: number; error: string; permanent: boolean; cause: Error }
  | { result: 'skipped'; reason: 'not_found' }
  | { result: 'skipped'; reason: 'not_sendable'; status: MessageStatus };

export interface DeliverOptions {
  /** True when the queue won't run this job again, so a failure is final. */
  lastAttempt: boolean;
}

interface EventInput {
  type: MessageEventType;
  attempt: number;
  error?: string;
}

/**
 * Turns an error into the text stored as a message's lastError, capped at
 * 1,000 characters.
 *
 * @param error - What the provider threw (unknown).
 * @returns string - The error's name and message, shortened if needed.
 */
export function describeError(error: unknown): string {
  const text =
    error instanceof Error ? `${error.name}: ${errorMessage(error)}` : errorMessage(error);
  return text.length > MAX_ERROR_LENGTH ? `${text.slice(0, MAX_ERROR_LENGTH - 1)}…` : text;
}

@Injectable()
export class MessageSender {
  private readonly logger = new Logger(MessageSender.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly email: EmailChannel,
  ) {}

  /**
   * Makes one attempt to send a message, and records the result with one event.
   *
   * - Sent: the message becomes `sent`, with a `sent` event.
   * - Failed, and it can be retried: it stays `sending` with the error in
   *   lastError, and an `attempt_failed` event. The caller retries the job.
   * - Failed for good (a permanent error, or the last attempt): it becomes
   *   `failed`, with a `failed` event.
   *
   * Skips messages that no longer exist, and messages that aren't queued or
   * sending: one the API marked failed because queueing timed out, or one
   * already sent or failed.
   *
   * @param messageId - ID of the message to send (string).
   * @param options - Whether this is the job's last attempt (DeliverOptions).
   * @returns Promise<DeliveryOutcome> - What happened: `sent`, `retrying`,
   *   `failed` or `skipped`, with the attempt number and error where they apply.
   * @throws Error - When the result can't be recorded in the database.
   */
  async deliver(messageId: string, options: DeliverOptions): Promise<DeliveryOutcome> {
    // Claim the message and count the attempt in one conditional update, so a
    // message that isn't sendable is never sent.
    const claimed = await this.prisma.message.updateMany({
      where: { id: messageId, status: { in: SENDABLE } },
      data: { status: MessageStatus.sending, attempts: { increment: 1 } },
    });

    if (claimed.count === 0) {
      const existing = await this.prisma.message.findUnique({
        where: { id: messageId },
        select: { status: true },
      });
      return existing
        ? { result: 'skipped', reason: 'not_sendable', status: existing.status }
        : { result: 'skipped', reason: 'not_found' };
    }

    const message = await this.prisma.message.findUniqueOrThrow({ where: { id: messageId } });
    const attempt = message.attempts;

    let providerMessageId: string;
    try {
      ({ providerMessageId } = await this.email.deliver(message));
    } catch (error) {
      return this.recordFailure(messageId, attempt, error, options);
    }

    const recorded = await this.record(
      messageId,
      { status: MessageStatus.sent, providerMessageId, sentAt: new Date(), lastError: null },
      { type: MessageEventType.sent, attempt },
    );
    if (!recorded) {
      // Only possible if something else changed the status mid-send.
      this.logger.warn(`Message ${messageId} was sent but its status had already changed`);
    }
    return { result: 'sent', attempt, providerMessageId };
  }

  /**
   * Records a failed attempt: retryable failures keep the message `sending`,
   * and permanent errors or the last attempt mark it `failed`.
   *
   * @param messageId - ID of the message (string).
   * @param attempt - The attempt that failed, from 1 (number).
   * @param error - What the provider threw (unknown).
   * @param options - Whether this was the job's last attempt (DeliverOptions).
   * @returns Promise<DeliveryOutcome> - `retrying` or `failed`, with the error's
   *   description and the error itself as `cause`, for logging its stack.
   * @throws Error - When the failure can't be recorded in the database.
   */
  private async recordFailure(
    messageId: string,
    attempt: number,
    error: unknown,
    options: DeliverOptions,
  ): Promise<DeliveryOutcome> {
    const description = describeError(error);
    const permanent = isPermanentFailure(error);

    if (permanent || options.lastAttempt) {
      await this.record(
        messageId,
        { status: MessageStatus.failed, lastError: description },
        { type: MessageEventType.failed, attempt, error: description },
      );
      return { result: 'failed', attempt, error: description, permanent, cause: toError(error) };
    }

    await this.record(
      messageId,
      { lastError: description },
      { type: MessageEventType.attempt_failed, attempt, error: description },
    );
    return { result: 'retrying', attempt, error: description, cause: toError(error) };
  }

  /**
   * Updates a message that is still `sending` and adds an event, in one
   * transaction. Nothing is written if the message's status changed meanwhile.
   *
   * @param messageId - ID of the message (string).
   * @param data - The fields to update (Prisma.MessageUpdateManyMutationInput).
   * @param event - The event to add (EventInput).
   * @returns Promise<boolean> - True when the message was updated and the event added.
   */
  private record(
    messageId: string,
    data: Prisma.MessageUpdateManyMutationInput,
    event: EventInput,
  ): Promise<boolean> {
    return this.prisma.$transaction(async (tx) => {
      const { count } = await tx.message.updateMany({
        where: { id: messageId, status: MessageStatus.sending },
        data,
      });
      if (count === 0) return false;
      await tx.messageEvent.create({
        data: { messageId, type: event.type, attempt: event.attempt, error: event.error ?? null },
      });
      return true;
    });
  }
}
