import { describe, expect, it } from 'vitest';
import { DeliveryError, errorMessage, isPermanentFailure } from './delivery-error.js';

describe('isPermanentFailure', () => {
  it('is true for a DeliveryError marked permanent', () => {
    expect(isPermanentFailure(new DeliveryError('550 No such user', true))).toBe(true);
  });

  it('is false for a DeliveryError marked temporary', () => {
    expect(isPermanentFailure(new DeliveryError('451 try again', false))).toBe(false);
  });

  it.each([
    ['a plain Error', new Error('boom')],
    ['a string', 'boom'],
    ['null', null],
  ])('treats %s as temporary', (_label, error) => {
    expect(isPermanentFailure(error)).toBe(false);
  });

  it('keeps the underlying error as the cause', () => {
    const cause = new Error('socket closed');

    expect(new DeliveryError('Could not send', false, { cause }).cause).toBe(cause);
  });
});

describe('errorMessage', () => {
  it('returns an error’s message', () => {
    expect(errorMessage(new Error('boom'))).toBe('boom');
  });

  it('joins the reasons of an AggregateError, whose own message is empty', () => {
    const error = new AggregateError([
      new Error('connect ECONNREFUSED ::1:1025'),
      new Error('connect ECONNREFUSED 127.0.0.1:1025'),
    ]);

    expect(errorMessage(error)).toBe(
      'connect ECONNREFUSED ::1:1025; connect ECONNREFUSED 127.0.0.1:1025',
    );
  });

  it('falls back to the error code, then the name, when the message is empty', () => {
    expect(errorMessage(Object.assign(new Error(''), { code: 'ESOCKET' }))).toBe('ESOCKET');
    expect(errorMessage(new TypeError(''))).toBe('TypeError');
  });

  it('turns other values into text, never empty', () => {
    expect(errorMessage('plain')).toBe('plain');
    expect(errorMessage('')).toBe('Unknown error');
  });
});
