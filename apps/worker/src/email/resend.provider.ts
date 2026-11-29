import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Resend } from 'resend';
import type { DeliveryResult } from '../channels/channel.js';
import { DeliveryError } from '../channels/delivery-error.js';
import type { EnvironmentVariables } from '../config/env.validation.js';
import { MESSAGE_ID_HEADER, type EmailProvider, type OutgoingEmail } from './email-provider.js';

/** A request to Resend that hasn't answered by then is abandoned and the job fails. */
export const RESEND_TIMEOUT_MS = 30_000;

/** Statuses where Resend says the request itself is wrong, so sending it again can't work. */
const PERMANENT_STATUSES: ReadonlySet<number> = new Set([400, 404, 405, 422]);

/**
 * Decides whether a Resend error is permanent, from Resend's error list
 * (https://resend.com/docs/api-reference/errors). Permanent: the request is
 * invalid (400, 404, 405, 422), or its idempotency key was used with another
 * payload (409 `invalid_idempotent_request`). Everything else is retried:
 * network errors and timeouts, rate limits and quotas (429), Resend's own
 * errors (5xx), other 409s, and 401 and 403. Those last two are usually a
 * problem with Neuron's API key or domain rather than with the email, so a fix
 * within the retry window still gets the email sent.
 *
 * @param statusCode - The HTTP status, or null when Resend couldn't be reached (number | null).
 * @param code - Resend's error name, e.g. `validation_error` (string).
 * @returns boolean - True when retrying can't help.
 */
export function isPermanentResendError(statusCode: number | null, code: string): boolean {
  if (statusCode === null) return false;
  if (statusCode === 409) return code === 'invalid_idempotent_request';
  return PERMANENT_STATUSES.has(statusCode);
}

/** An error answer from the Resend API, with its HTTP status and Resend's error code. */
export class ResendApiError extends DeliveryError {
  override readonly name = 'ResendApiError';

  constructor(
    message: string,
    readonly statusCode: number | null,
    readonly code: string,
  ) {
    super(message, isPermanentResendError(statusCode, code));
  }
}

/**
 * Sends email through the Resend API. Used in production.
 *
 * Each email is sent with Neuron's message ID as Resend's idempotency key, so
 * if a job runs again for a message Resend already accepted (a worker crashed
 * before recording `sent`), Resend returns the first email instead of sending
 * a second one. Resend keeps idempotency keys for 24 hours.
 */
@Injectable()
export class ResendProvider implements EmailProvider {
  readonly name = 'resend';
  private readonly client: Resend;
  /** Overridable so tests don't wait 30 seconds. */
  protected readonly timeoutMs: number = RESEND_TIMEOUT_MS;

  constructor(config: ConfigService<EnvironmentVariables, true>) {
    // Validated as required when EMAIL_PROVIDER=resend.
    this.client = new Resend(config.get('RESEND_API_KEY', { infer: true }));
  }

  /**
   * Sends the email through the Resend API, with the message ID as the
   * idempotency key and a timeout.
   *
   * @param email - The email to send (OutgoingEmail).
   * @returns Promise<DeliveryResult> - Resend's ID for the email.
   * @throws ResendApiError - When Resend rejects the email, can't be reached or doesn't answer in time.
   */
  async send(email: OutgoingEmail): Promise<DeliveryResult> {
    const signal = AbortSignal.timeout(this.timeoutMs);
    const { data, error } = await this.client.emails.send(
      {
        from: email.from,
        to: email.to,
        subject: email.subject,
        html: email.html,
        text: email.text ?? undefined,
        headers: { [MESSAGE_ID_HEADER]: email.messageId },
      },
      {
        idempotencyKey: `neuron-message/${email.messageId}`,
        signal,
      },
    );

    if (error) {
      // The SDK reports a timeout like any network failure, so check the signal.
      if (signal.aborted) {
        throw new ResendApiError(
          `Resend did not answer within ${this.timeoutMs}ms`,
          null,
          'timeout',
        );
      }
      const message =
        error.statusCode === null
          ? `Could not reach Resend: ${error.message}`
          : `Resend rejected the email (${error.statusCode} ${error.name}): ${error.message}`;
      throw new ResendApiError(message, error.statusCode, error.name);
    }
    return { providerMessageId: data.id };
  }
}
