import type { MessageEventType, MessageStatus } from '@neuron/core';

/**
 * The time zone the dashboard shows times in, and its label. Fixed to India
 * Standard Time for now. Pages render on the server, which doesn't know the
 * viewer's zone; showing each viewer their own is a later change (see
 * PROGRESS.md).
 */
export const DISPLAY_TIME_ZONE = 'Asia/Kolkata';
export const DISPLAY_TIME_ZONE_LABEL = 'IST';

/** Formatters for DISPLAY_TIME_ZONE, made once: building an Intl formatter costs far more than using one. */
const DATE = new Intl.DateTimeFormat('en-GB', {
  day: 'numeric',
  month: 'short',
  year: 'numeric',
  timeZone: DISPLAY_TIME_ZONE,
});
const DAY_MONTH = new Intl.DateTimeFormat('en-GB', {
  day: 'numeric',
  month: 'short',
  timeZone: DISPLAY_TIME_ZONE,
});
const TIME = new Intl.DateTimeFormat('en-GB', {
  hour: '2-digit',
  minute: '2-digit',
  timeZone: DISPLAY_TIME_ZONE,
});
const YEAR = new Intl.DateTimeFormat('en-GB', { year: 'numeric', timeZone: DISPLAY_TIME_ZONE });

/**
 * Reads an ISO 8601 timestamp.
 *
 * @param iso - The timestamp, or null (string | null).
 * @returns Date | null - The date, or null when there's none or it isn't valid.
 */
function parseTimestamp(iso: string | null): Date | null {
  if (!iso) return null;
  const date = new Date(iso);
  return Number.isNaN(date.getTime()) ? null : date;
}

/**
 * Writes a timestamp as a short, readable date and time in DISPLAY_TIME_ZONE,
 * the same whether it's rendered on the server or in the browser.
 *
 * @param iso - An ISO 8601 timestamp, or null (string | null).
 * @returns string - e.g. `29 Nov 2026, 17:27 IST`, or `—` for null.
 */
export function formatDateTime(iso: string | null): string {
  const date = parseTimestamp(iso);
  if (!date) return '—';
  return `${DATE.format(date)}, ${TIME.format(date)} ${DISPLAY_TIME_ZONE_LABEL}`;
}

/**
 * Writes a timestamp compactly for a table column, in DISPLAY_TIME_ZONE:
 * `30 Nov, 10:07`, with the year only when it isn't the current one. The
 * column's header names the time zone, so the cells don't repeat it.
 *
 * @param iso - An ISO 8601 timestamp, or null (string | null).
 * @param now - The current time, which decides whether the year is shown (Date, defaults to now).
 * @returns string - e.g. `30 Nov, 10:07` or `3 Jan 2025, 09:15`, or `—` for null.
 */
export function formatShortDateTime(iso: string | null, now: Date = new Date()): string {
  const date = parseTimestamp(iso);
  if (!date) return '—';
  const day = YEAR.format(date) === YEAR.format(now) ? DAY_MONTH : DATE;
  return `${day.format(date)}, ${TIME.format(date)}`;
}

/** How each status is shown. */
export const STATUS_LABELS: Record<MessageStatus, string> = {
  queued: 'Queued',
  sending: 'Sending',
  sent: 'Sent',
  failed: 'Failed',
};

/** How each event in a timeline is described. */
export const EVENT_LABELS: Record<MessageEventType, string> = {
  queued: 'Accepted and queued',
  attempt_failed: 'Attempt failed, will retry',
  sent: 'Sent to the provider',
  failed: 'Failed for good',
};

/** Why sign-in failed, by the `?error=` code the API or dashboard sends. */
export const SIGN_IN_ERRORS: Record<string, string> = {
  access_denied: 'Sign-in was cancelled on Google’s page.',
  google_error: 'Google couldn’t complete the sign-in. Try again.',
  invalid_state: 'The sign-in link expired or was opened in another browser. Try again.',
  invalid_request: 'Google sent back an incomplete answer. Try again.',
  email_not_verified: 'That Google account’s email address isn’t verified.',
  not_allowed: 'That Google account isn’t allowed to use this Neuron.',
  server_error: 'Something went wrong on our side. Try again in a moment.',
  session_expired: 'Your session has ended. Sign in again.',
};

/**
 * Turns a sign-in `?error=` code into a sentence for the sign-in page.
 *
 * @param code - The code from the URL, if any (string | string[] | undefined).
 * @returns string | null - The message, a generic one for unknown codes, or null when there's no error.
 */
export function signInErrorMessage(code: string | string[] | undefined): string | null {
  const value = Array.isArray(code) ? code[0] : code;
  if (!value) return null;
  return SIGN_IN_ERRORS[value] ?? 'Sign-in didn’t work. Try again.';
}
