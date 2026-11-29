import { BadRequestException } from '@nestjs/common';
import { describe, expect, it } from 'vitest';
import {
  hashSendEmailRequest,
  MAX_IDEMPOTENCY_KEY_LENGTH,
  parseIdempotencyKey,
} from './idempotency.js';

describe('parseIdempotencyKey', () => {
  it('returns undefined when the header is not sent', () => {
    expect(parseIdempotencyKey(undefined)).toBeUndefined();
  });

  it.each([
    ['a UUID', '0194f7a2-5b3c-7d4e-8f90-123456789abc'],
    ['letters, digits and punctuation', 'order-1234_welcome.v2:retry#1'],
    ['one character', 'a'],
    ['the longest allowed key', 'k'.repeat(MAX_IDEMPOTENCY_KEY_LENGTH)],
  ])('accepts %s, unchanged', (_label, key) => {
    expect(parseIdempotencyKey(key)).toBe(key);
  });

  it.each([
    ['an empty value', ''],
    ['a key over the limit', 'k'.repeat(MAX_IDEMPOTENCY_KEY_LENGTH + 1)],
    ['a space', 'order 1234'],
    ['surrounding spaces', ' order-1234 '],
    ['a tab', 'order\t1234'],
    ['a line break', 'order\r\n1234'],
    ['a non-ASCII character', 'commande-é'],
    ['the header sent twice (joined by Node)', 'key-one, key-two'],
    ['an array of values', ['key-one', 'key-two']],
  ])('rejects %s with 400', (_label, key) => {
    expect(() => parseIdempotencyKey(key)).toThrow(BadRequestException);
  });
});

describe('hashSendEmailRequest', () => {
  const email = { to: 'a@example.com', subject: 'Hi', html: '<p>Hi</p>' };

  it('is a hex SHA-256', () => {
    expect(hashSendEmailRequest(email)).toMatch(/^[0-9a-f]{64}$/);
  });

  it('does not depend on the order of the fields', () => {
    expect(hashSendEmailRequest({ html: '<p>Hi</p>', subject: 'Hi', to: 'a@example.com' })).toBe(
      hashSendEmailRequest(email),
    );
  });

  it('treats a missing text the same as no text', () => {
    expect(hashSendEmailRequest({ ...email, text: undefined })).toBe(hashSendEmailRequest(email));
  });

  it.each([
    ['recipient', { ...email, to: 'b@example.com' }],
    ['subject', { ...email, subject: 'Hello' }],
    ['html', { ...email, html: '<p>Hello</p>' }],
    ['text', { ...email, text: 'Hi' }],
  ])('changes when the %s changes', (_label, changed) => {
    expect(hashSendEmailRequest(changed)).not.toBe(hashSendEmailRequest(email));
  });

  it('cannot be fooled by moving text between fields', () => {
    expect(hashSendEmailRequest({ to: 'a@example.com', subject: 'ab', html: 'c' })).not.toBe(
      hashSendEmailRequest({ to: 'a@example.com', subject: 'a', html: 'bc' }),
    );
  });
});
