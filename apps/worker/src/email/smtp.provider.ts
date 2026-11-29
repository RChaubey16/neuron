import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { createTransport, type Transporter } from 'nodemailer';
import type SMTPConnection from 'nodemailer/lib/smtp-connection';
import type SMTPTransport from 'nodemailer/lib/smtp-transport';
import type { DeliveryResult } from '../channels/channel.js';
import { DeliveryError, errorMessage } from '../channels/delivery-error.js';
import type { EnvironmentVariables } from '../config/env.validation.js';
import { MESSAGE_ID_HEADER, type EmailProvider, type OutgoingEmail } from './email-provider.js';

/** An SMTP failure, with the server's reply code when there was one. */
export class SmtpDeliveryError extends DeliveryError {
  override readonly name = 'SmtpDeliveryError';

  constructor(
    message: string,
    /** The server's reply code, e.g. 550, or null when there was no reply (a connection error). */
    readonly responseCode: number | null,
    /** nodemailer's error code, e.g. `EAUTH` or `ECONNECTION`, when there was one. */
    readonly code: string | null,
    options?: ErrorOptions,
  ) {
    super(message, isPermanentSmtpError(responseCode, code), options);
  }
}

/**
 * Decides whether an SMTP failure is permanent. A 5xx reply means the server
 * refuses this email for good (e.g. 550, no such mailbox). 4xx replies are
 * temporary by definition, and connection errors and timeouts have no reply.
 * A failed login (`EAUTH`, often a 535) is retried even though it's a 5xx:
 * it's a problem with Neuron's SMTP settings, not with the email.
 *
 * @param responseCode - The server's reply code, or null when there was none (number | null).
 * @param code - nodemailer's error code, or null (string | null).
 * @returns boolean - True when retrying can't help.
 */
export function isPermanentSmtpError(responseCode: number | null, code: string | null): boolean {
  if (code === 'EAUTH') return false;
  return responseCode !== null && responseCode >= 500 && responseCode < 600;
}

/**
 * Wraps one of nodemailer's errors in an SmtpDeliveryError, keeping its
 * message, reply code and error code.
 *
 * @param error - What nodemailer threw (unknown).
 * @returns SmtpDeliveryError - The error, classified as permanent or temporary.
 */
function toDeliveryError(error: unknown): SmtpDeliveryError {
  const smtp = (
    typeof error === 'object' && error !== null ? error : {}
  ) as SMTPConnection.SMTPError;
  return new SmtpDeliveryError(
    errorMessage(error),
    typeof smtp.responseCode === 'number' ? smtp.responseCode : null,
    typeof smtp.code === 'string' ? smtp.code : null,
    { cause: error },
  );
}

/** Sends email over SMTP with nodemailer. Locally this delivers to Mailpit. */
@Injectable()
export class SmtpProvider implements EmailProvider {
  readonly name = 'smtp';
  private readonly transport: Transporter<SMTPTransport.SentMessageInfo>;

  constructor(config: ConfigService<EnvironmentVariables, true>) {
    const user = config.get('SMTP_USER', { infer: true });
    const password = config.get('SMTP_PASSWORD', { infer: true });

    this.transport = createTransport({
      host: config.get('SMTP_HOST', { infer: true }),
      port: config.get('SMTP_PORT', { infer: true }),
      secure: config.get('SMTP_SECURE', { infer: true }),
      auth: user && password ? { user, pass: password } : undefined,
      // Reuse connections instead of opening one per email.
      pool: true,
      // nodemailer waits up to 2 minutes by default; a stuck server should fail
      // the job well before that.
      connectionTimeout: 10_000,
      greetingTimeout: 10_000,
      socketTimeout: 30_000,
    });
  }

  /**
   * Sends the email over SMTP, with Neuron's message ID in a header.
   *
   * @param email - The email to send (OutgoingEmail).
   * @returns Promise<DeliveryResult> - The SMTP server's Message-ID for the email.
   * @throws SmtpDeliveryError - When the server refuses the email or the
   *   connection fails, marked permanent for a 5xx reply.
   */
  async send(email: OutgoingEmail): Promise<DeliveryResult> {
    let info: SMTPTransport.SentMessageInfo;
    try {
      info = await this.transport.sendMail({
        from: email.from,
        to: email.to,
        subject: email.subject,
        html: email.html,
        text: email.text ?? undefined,
        headers: { [MESSAGE_ID_HEADER]: email.messageId },
      });
    } catch (error) {
      throw toDeliveryError(error);
    }

    if (info.rejected.length > 0) {
      const rejection = info.rejectedErrors?.[0];
      throw new SmtpDeliveryError(
        `SMTP server rejected the recipient: ${rejection?.response ?? info.response}`,
        rejection?.responseCode ?? null,
        rejection?.code ?? null,
      );
    }
    return { providerMessageId: info.messageId };
  }

  /**
   * Closes the pooled SMTP connections when the worker shuts down.
   *
   * @returns void - The pool is closed.
   */
  close(): void {
    this.transport.close();
  }
}
