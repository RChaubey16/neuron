import { createHash } from 'node:crypto';
import { BadRequestException } from '@nestjs/common';
import type { SendEmailDto } from './send-email.dto.js';

/** The request header a client sets to make retries of `POST /v1/emails` safe. */
export const IDEMPOTENCY_KEY_HEADER = 'idempotency-key';

/** Response header set when the response is a replay of an earlier request's. */
export const IDEMPOTENT_REPLAYED_HEADER = 'Idempotent-Replayed';

/** How long a key is remembered after the request that first used it. */
export const IDEMPOTENCY_KEY_TTL_MS = 24 * 60 * 60 * 1000;

export const MAX_IDEMPOTENCY_KEY_LENGTH = 255;

/** Printable ASCII without spaces, e.g. a UUID or `order-1234-welcome`. */
const KEY_PATTERN = new RegExp(`^[\\x21-\\x7e]{1,${MAX_IDEMPOTENCY_KEY_LENGTH}}$`);

/**
 * Reads and checks the `Idempotency-Key` header. Node joins repeated headers
 * with ", ", so sending the header twice is rejected too.
 *
 * @param header - The header's value, if it was sent (string | string[] | undefined).
 * @returns string | undefined - The key, unchanged, or undefined when the header isn't sent.
 * @throws BadRequestException - When the key is empty, too long, or has spaces
 *   or non-ASCII characters.
 */
export function parseIdempotencyKey(header: string | string[] | undefined): string | undefined {
  if (header === undefined) return undefined;
  const value = Array.isArray(header) ? header.join(', ') : header;
  if (!KEY_PATTERN.test(value)) {
    throw new BadRequestException(
      `Idempotency-Key must be 1 to ${MAX_IDEMPOTENCY_KEY_LENGTH} printable ASCII characters ` +
        'with no spaces, such as a UUID',
    );
  }
  return value;
}

/**
 * Hashes a send request, after validation and trimming, so a retry with the
 * same email is recognised and a different email under the same key is not.
 * The fields are hashed in a fixed order: the order a client sends them in
 * doesn't matter.
 *
 * @param input - The validated request body (SendEmailDto).
 * @returns string - The hex SHA-256 of the recipient, subject, HTML and text.
 */
export function hashSendEmailRequest(input: SendEmailDto): string {
  const fields = [input.to, input.subject, input.html, input.text ?? null];
  return createHash('sha256').update(JSON.stringify(fields)).digest('hex');
}
