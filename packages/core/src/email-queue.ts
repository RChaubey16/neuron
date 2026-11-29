/**
 * The contract between the API, which adds email jobs, and the worker, which
 * sends them. Both import these so the queue name and job shape can't drift.
 */

/** BullMQ queue that holds emails waiting to be sent. */
export const EMAIL_QUEUE = 'email';

/** Job name for sending one message. */
export const SEND_EMAIL_JOB = 'send';

/**
 * Job payload. Only the message ID: the worker loads the message from Postgres,
 * which stays the single source of truth for its content and status.
 */
export interface SendEmailJobData {
  messageId: string;
}

/**
 * How many times the worker tries to send an email before giving up, counting
 * the first try. A permanent error (e.g. an invalid address) stops it sooner.
 */
export const EMAIL_SEND_ATTEMPTS = 5;

/**
 * Wait between attempts: 1 minute, then 2, 4 and 8, so the last attempt is
 * about 15 minutes after the first. Up to 20% jitter spreads out retries of
 * emails that failed together, e.g. during a provider outage.
 */
export const EMAIL_RETRY_BACKOFF = {
  type: 'exponential',
  delay: 60_000,
  jitter: 0.2,
} as const;

/** BullMQ queue for the worker's scheduled housekeeping jobs. */
export const MAINTENANCE_QUEUE = 'maintenance';

/** Job name for deleting expired `Idempotency-Key` records. */
export const PURGE_IDEMPOTENCY_KEYS_JOB = 'purge-idempotency-keys';
