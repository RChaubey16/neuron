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
 * The fields are hashed in a fixed order, and template variables by name, so
 * the order a client sends them in doesn't matter.
 *
 * A raw-HTML request is hashed exactly as before templates existed, so keys
 * stored then still match their retries. A template request starts with a
 * `template` marker, so it can never hash the same as a raw one.
 *
 * @param input - The validated request body (SendEmailDto).
 * @param variables - The template's checked variables, for a template request
 *   (Record<string, string | number>, optional).
 * @returns string - The hex SHA-256 of the request's fields.
 */
export function hashSendEmailRequest(
  input: SendEmailDto,
  variables?: Record<string, string | number>,
): string {
  const fields =
    input.templateId === undefined
      ? [input.to, input.subject, input.html, input.text ?? null]
      : [
          'template',
          input.to,
          input.subject ?? null,
          input.templateId,
          Object.entries(variables ?? {}).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)),
        ];
  return createHash('sha256').update(JSON.stringify(fields)).digest('hex');
}
