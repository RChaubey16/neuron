import { InjectQueue } from '@nestjs/bullmq';
import {
  ConflictException,
  Injectable,
  Logger,
  NotFoundException,
  ServiceUnavailableException,
  UnprocessableEntityException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { EMAIL_QUEUE, SEND_EMAIL_JOB, type SendEmailJobData } from '@neuron/core';
import type { ApiKey, Message } from '@neuron/db';
import { MessageStatus, Prisma } from '@neuron/db';
import { Queue } from 'bullmq';
import { withTimeout } from '../common/with-timeout.js';
import type { EnvironmentVariables } from '../config/env.validation.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { hashSendEmailRequest, IDEMPOTENCY_KEY_TTL_MS } from './idempotency.js';
import type { SendEmailDto } from './send-email.dto.js';

/** How long to wait for Redis to accept a job before giving up on the request. */
export const ENQUEUE_TIMEOUT_MS = 5_000;

/**
 * How many times to try claiming an Idempotency-Key. A second try is only
 * needed when the key that blocked the first one disappears before it can be
 * read (it expired, or its request failed to queue and released it).
 */
const MAX_CLAIM_ATTEMPTS = 3;

export interface SendEmailResponse {
  id: string;
  status: typeof MessageStatus.queued;
}

export interface SendEmailResult {
  response: SendEmailResponse;
  /** True when an Idempotency-Key matched an earlier request, and no email was created. */
  replayed: boolean;
}

/** What `GET /v1/emails/:id` returns. Dates are ISO 8601 strings in JSON. */
export interface EmailStatusResponse {
  id: string;
  status: MessageStatus;
  from: string;
  to: string;
  subject: string;
  /** Send attempts the worker has made so far. */
  attempts: number;
  /** The provider's ID for the email once it's sent (e.g. Resend's). */
  providerMessageId: string | null;
  /** Why the last attempt failed, if it did. */
  lastError: string | null;
  createdAt: Date;
  sentAt: Date | null;
}

type KeyClaim =
  | { kind: 'created'; messageId: string }
  | { kind: 'existing'; messageId: string; requestHash: string }
  | { kind: 'gone' };

@Injectable()
export class EmailsService {
  private readonly logger = new Logger(EmailsService.name);
  private readonly from: string;
  /** How long to wait for Redis to accept a job. A field so tests can shorten it. */
  enqueueTimeoutMs = ENQUEUE_TIMEOUT_MS;

  constructor(
    private readonly prisma: PrismaService,
    @InjectQueue(EMAIL_QUEUE) private readonly queue: Queue<SendEmailJobData>,
    config: ConfigService<EnvironmentVariables, true>,
  ) {
    this.from = config.get('EMAIL_FROM', { infer: true });
  }

  /**
   * Records the message, then queues it for the worker. The message is written
   * first so it exists (and has an ID) before any worker can pick up the job.
   *
   * With an Idempotency-Key, a request that repeats an earlier one (same key,
   * same body, within 24 hours) gets that request's response back and nothing
   * is sent again. The same key with a different body is rejected with 422.
   *
   * If the job can't be queued, the message is marked failed and the client
   * gets a 503 to retry, rather than a 202 for an email that will never send.
   */
  async send(
    apiKey: ApiKey,
    input: SendEmailDto,
    idempotencyKey?: string,
  ): Promise<SendEmailResult> {
    if (idempotencyKey === undefined) {
      const message = await this.createMessage(this.prisma, apiKey, input);
      await this.enqueue(message.id);
      return { response: accepted(message.id), replayed: false };
    }

    const requestHash = hashSendEmailRequest(input);
    for (let attempt = 1; attempt <= MAX_CLAIM_ATTEMPTS; attempt++) {
      const claim = await this.claimKey(apiKey, idempotencyKey, requestHash, input);

      if (claim.kind === 'created') {
        await this.enqueue(claim.messageId);
        return { response: accepted(claim.messageId), replayed: false };
      }
      if (claim.kind === 'existing') {
        if (claim.requestHash !== requestHash) {
          throw new UnprocessableEntityException(
            'This Idempotency-Key was already used with a different request body. ' +
              'Use a new key for a different email.',
          );
        }
        return { response: accepted(claim.messageId), replayed: true };
      }
    }

    // Only reachable if the key keeps changing hands between requests.
    throw new ConflictException(
      'Another request with this Idempotency-Key is in progress. Try again shortly.',
    );
  }

  /** A message the API key's user owns. Another user's message is reported as not found. */
  async getStatus(apiKey: ApiKey, id: string): Promise<EmailStatusResponse> {
    const message = await this.prisma.message.findFirst({
      where: { id, userId: apiKey.userId },
      select: {
        id: true,
        status: true,
        from: true,
        to: true,
        subject: true,
        attempts: true,
        providerMessageId: true,
        lastError: true,
        createdAt: true,
        sentAt: true,
      },
    });
    if (!message) {
      throw new NotFoundException('Message not found');
    }
    return message;
  }

  /**
   * Creates the message and records the key in one transaction, so either both
   * exist or neither does. When another request already holds the key, the
   * primary key on (api_key_id, key) makes this insert fail (Postgres waits for
   * that request's transaction first), the message is rolled back, and the
   * other request's message is returned instead. Expired keys are ignored.
   */
  private async claimKey(
    apiKey: ApiKey,
    key: string,
    requestHash: string,
    input: SendEmailDto,
  ): Promise<KeyClaim> {
    try {
      const message = await this.prisma.$transaction(async (tx) => {
        const now = new Date();
        // An expired key the worker hasn't cleaned up yet is free to reuse.
        await tx.idempotencyKey.deleteMany({
          where: { apiKeyId: apiKey.id, key, expiresAt: { lte: now } },
        });
        const created = await this.createMessage(tx, apiKey, input);
        await tx.idempotencyKey.create({
          data: {
            apiKeyId: apiKey.id,
            key,
            requestHash,
            messageId: created.id,
            expiresAt: new Date(now.getTime() + IDEMPOTENCY_KEY_TTL_MS),
          },
        });
        return created;
      });
      return { kind: 'created', messageId: message.id };
    } catch (error) {
      if (!isUniqueViolation(error)) throw error;
    }

    const existing = await this.prisma.idempotencyKey.findFirst({
      where: { apiKeyId: apiKey.id, key, expiresAt: { gt: new Date() } },
      select: { messageId: true, requestHash: true },
    });
    return existing ? { kind: 'existing', ...existing } : { kind: 'gone' };
  }

  private createMessage(
    db: Prisma.TransactionClient,
    apiKey: ApiKey,
    input: SendEmailDto,
  ): Promise<Message> {
    return db.message.create({
      data: {
        userId: apiKey.userId,
        apiKeyId: apiKey.id,
        from: this.from,
        to: input.to,
        subject: input.subject,
        html: input.html,
        text: input.text ?? null,
        status: MessageStatus.queued,
      },
    });
  }

  private async enqueue(messageId: string): Promise<void> {
    try {
      await withTimeout(
        // jobId = message ID: BullMQ ignores a second job with the same ID.
        this.queue.add(SEND_EMAIL_JOB, { messageId }, { jobId: messageId }),
        this.enqueueTimeoutMs,
        'Adding the email job',
      );
    } catch (error) {
      this.logger.error(`Could not queue message ${messageId}: ${String(error)}`);
      await this.markUnqueued(messageId, error);
      throw new ServiceUnavailableException(
        'The email queue is unavailable, so the email was not sent. Try again shortly.',
      );
    }
  }

  /**
   * Marks the message failed, and releases its Idempotency-Key so the client's
   * retry with the same key creates a new message instead of replaying this one.
   */
  private async markUnqueued(id: string, error: unknown): Promise<void> {
    try {
      await this.prisma.$transaction([
        this.prisma.message.update({
          where: { id },
          data: {
            status: MessageStatus.failed,
            lastError: `Could not be queued: ${String(error)}`,
          },
        }),
        this.prisma.idempotencyKey.deleteMany({ where: { messageId: id } }),
      ]);
    } catch (updateError) {
      // The request still fails with 503. A retry with the same key would get
      // this message back; the log says which one.
      this.logger.error(`Could not mark message ${id} as failed: ${String(updateError)}`);
    }
  }
}

function accepted(id: string): SendEmailResponse {
  return { id, status: MessageStatus.queued };
}

/** Postgres refused an insert because the unique key already exists. */
function isUniqueViolation(error: unknown): boolean {
  return error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002';
}
