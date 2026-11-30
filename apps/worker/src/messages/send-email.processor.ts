import { Processor, WorkerHost } from '@nestjs/bullmq';
import type { OnApplicationBootstrap, OnApplicationShutdown } from '@nestjs/common';
import { Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { EMAIL_QUEUE, SEND_EMAIL_JOB, type SendEmailJobData } from '@neuron/core';
import { type Job, UnrecoverableError } from 'bullmq';
import { toError } from '../common/logging.js';
import type { EnvironmentVariables } from '../config/env.validation.js';
import { type DeliveryOutcome, MessageSender } from './message-sender.service.js';

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Checks whether BullMQ will run the job again if this attempt fails. During an
 * attempt, attemptsMade counts the attempts that already failed. A job added
 * without `attempts` gets one try.
 *
 * @param job - The job being processed; only attemptsMade and opts are used
 *   (Pick<Job<unknown>, 'attemptsMade' | 'opts'>).
 * @returns boolean - True when this is the job's last attempt.
 */
export function isLastAttempt(job: Pick<Job<unknown>, 'attemptsMade' | 'opts'>): boolean {
  return job.attemptsMade + 1 >= (job.opts.attempts ?? 1);
}

/**
 * Checks a job's payload. Anything malformed can never succeed, so it isn't retried.
 *
 * @param data - The job's data from Redis (unknown).
 * @returns SendEmailJobData - The message ID to send.
 * @throws UnrecoverableError - When the payload has no valid message ID.
 */
export function parseJobData(data: unknown): SendEmailJobData {
  if (
    typeof data === 'object' &&
    data !== null &&
    'messageId' in data &&
    typeof data.messageId === 'string' &&
    UUID_PATTERN.test(data.messageId)
  ) {
    return { messageId: data.messageId };
  }
  throw new UnrecoverableError(`Invalid job data: ${JSON.stringify(data)}`);
}

@Processor(EMAIL_QUEUE)
export class SendEmailProcessor
  extends WorkerHost
  implements OnApplicationBootstrap, OnApplicationShutdown
{
  private readonly logger = new Logger(SendEmailProcessor.name);

  constructor(
    private readonly sender: MessageSender,
    private readonly config: ConfigService<EnvironmentVariables, true>,
  ) {
    super();
  }

  /**
   * Applies WORKER_CONCURRENCY. The worker is created with BullMQ's default concurrency.
   *
   * @returns void - The concurrency is set.
   */
  onApplicationBootstrap(): void {
    this.worker.concurrency = this.config.get('WORKER_CONCURRENCY', { infer: true });
  }

  /**
   * Logs that the worker stopped. Runs in the last shutdown phase: by then
   * @nestjs/bullmq has closed the worker (in onModuleDestroy), which waits for
   * jobs in progress to finish.
   *
   * @param signal - The signal that stopped the process, if any (string, optional).
   * @returns void - The stop is logged.
   */
  onApplicationShutdown(signal?: string): void {
    this.logger.log(`Worker stopped${signal ? ` (${signal})` : ''}: jobs in progress finished`);
  }

  /**
   * Makes one attempt to send the email a job is for, and logs the outcome.
   * A failed attempt is thrown back to BullMQ: a plain Error when it should
   * retry (after the job's backoff), an UnrecoverableError when the message
   * failed for good, which moves the job to BullMQ's failed (dead-letter) set.
   * Failures are logged with the provider's error, so its stack is kept, and
   * an unexpected error (e.g. the database is down) is logged before it's
   * thrown back for BullMQ to retry.
   *
   * @param job - The BullMQ job (Job<unknown>).
   * @returns Promise<DeliveryOutcome> - `sent` or `skipped`, stored on the completed job in Redis.
   * @throws Error - When the attempt failed and will be retried.
   * @throws UnrecoverableError - When the message failed for good, or the job's
   *   name or payload is invalid.
   */
  async process(job: Job<unknown>): Promise<DeliveryOutcome> {
    if (job.name !== SEND_EMAIL_JOB) {
      throw new UnrecoverableError(`Unknown job name: ${job.name}`);
    }
    const { messageId } = parseJobData(job.data);

    let outcome: DeliveryOutcome;
    try {
      outcome = await this.sender.deliver(messageId, { lastAttempt: isLastAttempt(job) });
    } catch (error) {
      // Not a delivery failure (those come back as outcomes) but something
      // unexpected, such as the database going away mid-attempt. BullMQ
      // retries the job; the log keeps the stack.
      this.logger.error(`Could not process the job for message ${messageId}`, toError(error));
      throw error;
    }

    switch (outcome.result) {
      case 'sent':
        this.logger.log(
          `Sent message ${messageId} on attempt ${outcome.attempt} ` +
            `(provider ID ${outcome.providerMessageId})`,
        );
        return outcome;
      case 'retrying':
        this.logger.warn(
          `Attempt ${outcome.attempt} for message ${messageId} failed, will retry: ${outcome.error}`,
          outcome.cause,
        );
        throw new Error(outcome.error, { cause: outcome.cause });
      case 'failed':
        this.logger.error(
          `Message ${messageId} failed on attempt ${outcome.attempt}` +
            `${outcome.permanent ? ' (permanent error)' : ', no attempts left'}: ${outcome.error}`,
          outcome.cause,
        );
        throw new UnrecoverableError(outcome.error);
      case 'skipped':
        this.logger.warn(
          outcome.reason === 'not_found'
            ? `Skipped message ${messageId}: it no longer exists`
            : `Skipped message ${messageId}: its status is ${outcome.status}`,
        );
        return outcome;
    }
  }
}
