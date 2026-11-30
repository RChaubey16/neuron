import { InjectQueue } from '@nestjs/bullmq';
import {
  BadRequestException,
  ConflictException,
  Injectable,
  Logger,
  NotFoundException,
  ServiceUnavailableException,
  UnprocessableEntityException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import {
  EMAIL_QUEUE,
  EMAIL_RETRY_BACKOFF,
  EMAIL_SEND_ATTEMPTS,
  SEND_EMAIL_JOB,
  type SendEmailJobData,
  checkTemplateVariables,
  type TemplateId,
} from '@neuron/core';
import type { ApiKey, Message } from '@neuron/db';
import { MessageEventType, MessageStatus, Prisma } from '@neuron/db';
import { renderTemplate } from '@neuron/templates';
import { Queue } from 'bullmq';
import { withTimeout } from '../common/with-timeout.js';
import type { EnvironmentVariables } from '../config/env.validation.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { rateLimitExceeded } from '../rate-limit/rate-limit.http.js';
import { type EmailReservation, RateLimitService } from '../rate-limit/rate-limit.service.js';
import { hashSendEmailRequest, IDEMPOTENCY_KEY_TTL_MS } from './idempotency.js';
import type { SendEmailDto } from './send-email.dto.js';
import { toError } from '../common/logging.js';

/** How long to wait for Redis to accept a job before giving up on the request. */
export const ENQUEUE_TIMEOUT_MS = 5_000;

/**
 * How many times to try claiming an Idempotency-Key. A second try is only
 * needed when the key that blocked the first one disappears before it can be
 * read (it expired, or its request failed to queue and released it).
 */
const MAX_CLAIM_ATTEMPTS = 3;

/** What the daily quota limits, for its 429 message. */
const DAILY_QUOTA = 'emails today for this account';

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
  /** The template the email was built from, or null for raw HTML. */
  templateId: string | null;
  createdAt: Date;
  sentAt: Date | null;
  /** The message's timeline, oldest first. */
  events: EmailEventResponse[];
}

/** One step in a message's timeline. */
export interface EmailEventResponse {
  type: MessageEventType;
  /** Which send attempt it's about, from 1. 0 for events before any attempt. */
  attempt: number;
  /** Why the attempt failed, for `attempt_failed` and `failed`. */
  error: string | null;
  createdAt: Date;
}

/** What a message will contain, from raw HTML or built from a template. */
interface EmailContent {
  to: string;
  subject: string;
  html: string;
  text: string | null;
  templateId: TemplateId | null;
  variables: Record<string, string | number> | null;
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
    private readonly rateLimits: RateLimitService,
    config: ConfigService<EnvironmentVariables, true>,
  ) {
    this.from = config.get('EMAIL_FROM', { infer: true });
  }

  /**
   * Records the message, then queues it for the worker. The message is written
   * first so it exists (and has an ID) before any worker can pick up the job.
   * A template is checked and rendered first, so the stored message holds the
   * exact email that will be sent, and bad variables never use up the quota.
   *
   * With an Idempotency-Key, a request that repeats an earlier one (same key,
   * same body, within 24 hours) gets that request's response back and nothing
   * is sent again. The same key with a different body is rejected with 422.
   *
   * If the job can't be queued, the message is marked failed and the client
   * gets a 503 to retry, rather than a 202 for an email that will never send.
   *
   * @param apiKey - The API key the request authenticated with (ApiKey).
   * @param input - The validated request body (SendEmailDto).
   * @param idempotencyKey - The request's Idempotency-Key, if it sent one (string, optional).
   * @returns Promise<SendEmailResult> - The 202 response body, and whether it
   *   replays an earlier request's response.
   * @throws BadRequestException - When the template's variables are missing or invalid.
   * @throws UnprocessableEntityException - When the key was already used with a different body.
   * @throws ServiceUnavailableException - When the job can't be queued.
   * @throws ConflictException - When the key keeps changing hands between requests.
   * @throws RateLimitExceededException - When the user has sent their daily
   *   quota of emails. A replay is still answered: it sends nothing new.
   */
  async send(
    apiKey: ApiKey,
    input: SendEmailDto,
    idempotencyKey?: string,
  ): Promise<SendEmailResult> {
    const content = await this.buildContent(input);

    // The email is counted before it's created, and given back whenever it
    // turns out not to be sent: a replay, a 422, or a 503 from the queue.
    const reservation = await this.rateLimits.reserveEmail(apiKey.userId);
    try {
      if (idempotencyKey === undefined) {
        this.refuseIfOverQuota(reservation);
        const message = await this.createMessage(this.prisma, apiKey, content);
        await this.enqueue(message.id);
        return { response: accepted(message.id), replayed: false };
      }

      const requestHash = hashSendEmailRequest(input, content.variables ?? undefined);
      if (reservation.result && !reservation.result.allowed) {
        // Over the quota, a replay is still answered: it sends nothing new.
        const existing = await this.findKey(apiKey, idempotencyKey);
        if (!existing) throw rateLimitExceeded(reservation.result, DAILY_QUOTA);
        return replay(existing, requestHash);
      }

      for (let attempt = 1; attempt <= MAX_CLAIM_ATTEMPTS; attempt++) {
        const claim = await this.claimKey(apiKey, idempotencyKey, requestHash, content);

        if (claim.kind === 'created') {
          await this.enqueue(claim.messageId);
          return { response: accepted(claim.messageId), replayed: false };
        }
        if (claim.kind === 'existing') {
          await reservation.release();
          return replay(claim, requestHash);
        }
      }

      // Only reachable if the key keeps changing hands between requests.
      throw new ConflictException(
        'Another request with this Idempotency-Key is in progress. Try again shortly.',
      );
    } catch (error) {
      await reservation.release();
      throw error;
    }
  }

  /**
   * Works out what the message will contain. Raw HTML is used as sent; a
   * template's variables are checked and the template rendered.
   *
   * @param input - The validated request body (SendEmailDto).
   * @returns Promise<EmailContent> - The recipient, subject, HTML, text, and the
   *   template and checked variables when one is used.
   * @throws BadRequestException - Listing every problem with the variables.
   */
  private async buildContent(input: SendEmailDto): Promise<EmailContent> {
    if (input.templateId === undefined) {
      // The DTO requires subject and html when there's no template.
      return {
        to: input.to,
        subject: input.subject ?? '',
        html: input.html ?? '',
        text: input.text ?? null,
        templateId: null,
        variables: null,
      };
    }

    const checked = checkTemplateVariables(input.templateId, input.variables);
    if (!checked.ok) {
      throw new BadRequestException(checked.errors);
    }
    const rendered = await renderTemplate(input.templateId, checked.variables, input.subject);
    return {
      to: input.to,
      subject: rendered.subject,
      html: rendered.html,
      text: rendered.text,
      templateId: input.templateId,
      variables: checked.variables,
    };
  }

  /**
   * Refuses the request when the user's daily email quota is used up.
   *
   * @param reservation - The result of counting this email (EmailReservation).
   * @returns void - Nothing, when the email is within the quota or couldn't be counted.
   * @throws RateLimitExceededException - When the quota is used up.
   */
  private refuseIfOverQuota(reservation: EmailReservation): void {
    if (reservation.result && !reservation.result.allowed) {
      throw rateLimitExceeded(reservation.result, DAILY_QUOTA);
    }
  }

  /**
   * Finds the unexpired Idempotency-Key record for this API key and key.
   *
   * @param apiKey - The API key the request authenticated with (ApiKey).
   * @param key - The request's Idempotency-Key (string).
   * @returns Promise<{ messageId: string; requestHash: string } | null> - The
   *   message it created and the hash of its body, or null when there's none.
   */
  private findKey(
    apiKey: ApiKey,
    key: string,
  ): Promise<{ messageId: string; requestHash: string } | null> {
    return this.prisma.idempotencyKey.findFirst({
      where: { apiKeyId: apiKey.id, key, expiresAt: { gt: new Date() } },
      select: { messageId: true, requestHash: true },
    });
  }

  /**
   * Finds a message the API key's user owns, and returns its delivery status
   * and timeline.
   *
   * @param apiKey - The API key the request authenticated with (ApiKey).
   * @param id - The message ID (string).
   * @returns Promise<EmailStatusResponse> - The message's status, attempts,
   *   provider ID, last error, timestamps and events, without the body.
   * @throws NotFoundException - When the message doesn't exist or belongs to another user.
   */
  async getStatus(apiKey: ApiKey, id: string): Promise<EmailStatusResponse> {
    const message = await this.prisma.message.findFirst({
      where: { id, userId: apiKey.userId },
      select: {
        id: true,
        status: true,
        from: true,
        to: true,
        subject: true,
        templateId: true,
        attempts: true,
        providerMessageId: true,
        lastError: true,
        createdAt: true,
        sentAt: true,
        events: {
          select: { type: true, attempt: true, error: true, createdAt: true },
          // IDs are UUIDv7, so they break ties between events in the same millisecond.
          orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
        },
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
   *
   * @param apiKey - The API key the request authenticated with (ApiKey).
   * @param key - The request's Idempotency-Key (string).
   * @param requestHash - The hash of the request body (string).
   * @param content - What the message will contain (EmailContent).
   * @returns Promise<KeyClaim> - `created` with the new message's ID, `existing`
   *   with the message and body hash already stored for the key, or `gone` when
   *   the key that blocked this one disappeared before it could be read.
   */
  private async claimKey(
    apiKey: ApiKey,
    key: string,
    requestHash: string,
    content: EmailContent,
  ): Promise<KeyClaim> {
    try {
      const message = await this.prisma.$transaction(async (tx) => {
        const now = new Date();
        // An expired key the worker hasn't cleaned up yet is free to reuse.
        await tx.idempotencyKey.deleteMany({
          where: { apiKeyId: apiKey.id, key, expiresAt: { lte: now } },
        });
        const created = await this.createMessage(tx, apiKey, content);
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

    const existing = await this.findKey(apiKey, key);
    return existing ? { kind: 'existing', ...existing } : { kind: 'gone' };
  }

  /**
   * Stores a new message with status `queued`, sent from EMAIL_FROM, and its
   * `queued` event. Prisma writes both in one transaction.
   *
   * @param db - The Prisma client, or the transaction to write in (Prisma.TransactionClient).
   * @param apiKey - The API key sending the message (ApiKey).
   * @param content - What the message contains (EmailContent).
   * @returns Promise<Message> - The stored message.
   */
  private createMessage(
    db: Prisma.TransactionClient,
    apiKey: ApiKey,
    content: EmailContent,
  ): Promise<Message> {
    return db.message.create({
      data: {
        userId: apiKey.userId,
        apiKeyId: apiKey.id,
        from: this.from,
        to: content.to,
        subject: content.subject,
        html: content.html,
        text: content.text,
        templateId: content.templateId,
        variables: content.variables ?? Prisma.DbNull,
        status: MessageStatus.queued,
        events: { create: { type: MessageEventType.queued, attempt: 0 } },
      },
    });
  }

  /**
   * Adds the message's send job to the queue, using the message ID as the job
   * ID, with the retry policy from packages/core. If Redis doesn't accept it in
   * time, the message is marked failed.
   *
   * @param messageId - ID of the message to send (string).
   * @returns Promise<void> - Resolves once Redis has accepted the job.
   * @throws ServiceUnavailableException - When the job can't be queued.
   */
  private async enqueue(messageId: string): Promise<void> {
    try {
      await withTimeout(
        // jobId = message ID: BullMQ ignores a second job with the same ID.
        this.queue.add(
          SEND_EMAIL_JOB,
          { messageId },
          { jobId: messageId, attempts: EMAIL_SEND_ATTEMPTS, backoff: EMAIL_RETRY_BACKOFF },
        ),
        this.enqueueTimeoutMs,
        'Adding the email job',
      );
    } catch (error) {
      this.logger.error(`Could not queue message ${messageId}`, toError(error));
      await this.markUnqueued(messageId, error);
      throw new ServiceUnavailableException(
        'The email queue is unavailable, so the email was not sent. Try again shortly.',
      );
    }
  }

  /**
   * Marks the message failed with a `failed` event, and releases its
   * Idempotency-Key so the client's retry with the same key creates a new
   * message instead of replaying this one.
   * A failure here is logged, not thrown: the request fails with 503 either way.
   *
   * @param id - ID of the message that couldn't be queued (string).
   * @param error - Why queueing failed, stored as the message's lastError (unknown).
   * @returns Promise<void> - Resolves once the update has run or failed.
   */
  private async markUnqueued(id: string, error: unknown): Promise<void> {
    const reason = `Could not be queued: ${String(error)}`;
    try {
      await this.prisma.$transaction([
        this.prisma.message.update({
          where: { id },
          data: {
            status: MessageStatus.failed,
            lastError: reason,
            events: { create: { type: MessageEventType.failed, attempt: 0, error: reason } },
          },
        }),
        this.prisma.idempotencyKey.deleteMany({ where: { messageId: id } }),
      ]);
    } catch (updateError) {
      // The request still fails with 503. A retry with the same key would get
      // this message back; the log says which one.
      this.logger.error(`Could not mark message ${id} as failed`, toError(updateError));
    }
  }
}

/**
 * Answers a request that repeats an earlier one's Idempotency-Key.
 *
 * @param stored - The message the key created and the hash of its body
 *   ({ messageId: string; requestHash: string }).
 * @param requestHash - The hash of this request's body (string).
 * @returns SendEmailResult - The earlier request's response, marked as a replay.
 * @throws UnprocessableEntityException - When this request's body is different.
 */
function replay(
  stored: { messageId: string; requestHash: string },
  requestHash: string,
): SendEmailResult {
  if (stored.requestHash !== requestHash) {
    throw new UnprocessableEntityException(
      'This Idempotency-Key was already used with a different request body. ' +
        'Use a new key for a different email.',
    );
  }
  return { response: accepted(stored.messageId), replayed: true };
}

/**
 * Builds the 202 response for an accepted message.
 *
 * @param id - The message ID (string).
 * @returns SendEmailResponse - The message ID with status `queued`.
 */
function accepted(id: string): SendEmailResponse {
  return { id, status: MessageStatus.queued };
}

/**
 * Checks whether Postgres refused an insert because the unique key already exists.
 *
 * @param error - The error Prisma threw (unknown).
 * @returns boolean - True for Prisma's unique constraint error (P2002).
 */
function isUniqueViolation(error: unknown): boolean {
  return error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002';
}
