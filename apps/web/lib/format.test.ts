import { MESSAGE_EVENT_TYPES, MESSAGE_STATUSES } from '@neuron/core';
import { describe, expect, it } from 'vitest';
import {
  EVENT_LABELS,
  formatDateTime,
  formatShortDateTime,
  SIGN_IN_ERRORS,
  signInErrorMessage,
  STATUS_LABELS,
} from './format';

describe('formatDateTime', () => {
  it('writes the date and time in IST', () => {
    expect(formatDateTime('2026-11-29T11:57:13.000Z')).toBe('29 Nov 2026, 17:27 IST');
  });

  it('moves to the next day when it is already past midnight in IST', () => {
    expect(formatDateTime('2026-11-29T20:45:00.000Z')).toBe('30 Nov 2026, 02:15 IST');
  });

  it.each([null, '', 'not a date'])('writes %j as a dash', (value) => {
    expect(formatDateTime(value)).toBe('—');
  });
});

describe('formatShortDateTime', () => {
  const now = new Date('2026-11-30T06:00:00.000Z');

  it('leaves out the year and the zone for this year', () => {
    expect(formatShortDateTime('2026-11-30T04:37:00.000Z', now)).toBe('30 Nov, 10:07');
  });

  it('shows the year for another year', () => {
    expect(formatShortDateTime('2025-01-03T03:45:00.000Z', now)).toBe('3 Jan 2025, 09:15');
  });

  it('decides the year in IST: 31 Dec 20:00 UTC is already next year there', () => {
    expect(formatShortDateTime('2025-12-31T20:00:00.000Z', now)).toBe('1 Jan, 01:30');
  });

  it.each([null, 'not a date'])('writes %j as a dash', (value) => {
    expect(formatShortDateTime(value, now)).toBe('—');
  });
});

describe('labels', () => {
  it('has a label for every message status', () => {
    expect(Object.keys(STATUS_LABELS).sort()).toEqual([...MESSAGE_STATUSES].sort());
  });

  it('has a label for every event type', () => {
    expect(Object.keys(EVENT_LABELS).sort()).toEqual([...MESSAGE_EVENT_TYPES].sort());
  });
});

describe('signInErrorMessage', () => {
  it('returns nothing when there is no error', () => {
    expect(signInErrorMessage(undefined)).toBeNull();
    expect(signInErrorMessage('')).toBeNull();
  });

  it.each([
    'access_denied',
    'google_error',
    'invalid_state',
    'invalid_request',
    'email_not_verified',
    'not_allowed',
    'server_error',
  ])('explains the API’s %s code', (code) => {
    expect(signInErrorMessage(code)).toBe(SIGN_IN_ERRORS[code]);
  });

  it('explains an expired session', () => {
    expect(signInErrorMessage('session_expired')).toMatch(/session has ended/);
  });

  it('uses the first value when the code is repeated', () => {
    expect(signInErrorMessage(['not_allowed', 'server_error'])).toBe(SIGN_IN_ERRORS['not_allowed']);
  });

  it('gives a general message for an unknown code, without repeating it', () => {
    const message = signInErrorMessage('<script>');

    expect(message).toBe('Sign-in didn’t work. Try again.');
  });
});
