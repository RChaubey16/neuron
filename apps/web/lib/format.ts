import type { MessageEventType, MessageStatus } from '@neuron/core';

/**
 * Writes a timestamp as a short, readable date and time in UTC, so it reads
 * the same on the server and in the browser.
 *
 * @param iso - An ISO 8601 timestamp, or null (string | null).
 * @returns string - e.g. `29 Nov 2026, 11:57 UTC`, or `—` for null.
 */
export function formatDateTime(iso: string | null): string {
  if (!iso) return '—';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '—';
  const day = date.toLocaleDateString('en-GB', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    timeZone: 'UTC',
  });
  const time = date.toLocaleTimeString('en-GB', {
    hour: '2-digit',
    minute: '2-digit',
    timeZone: 'UTC',
  });
  return `${day}, ${time} UTC`;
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
