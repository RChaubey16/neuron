/** Example values shared by the docs pages, so the examples line up across pages. */

/** An example email ID. */
export const EXAMPLE_EMAIL_ID = '0193a5c2-7f4e-7c1a-9b2d-5e8f1a3c6d70';

/** An example sender: the address Neuron's server sends from. */
const EXAMPLE_FROM = 'Neuron <noreply@neuron.ruturaj.xyz>';

/** What `GET /v1/emails/:id` returns for an email sent on its first attempt. */
export const EXAMPLE_SENT_EMAIL = {
  id: EXAMPLE_EMAIL_ID,
  status: 'sent',
  from: EXAMPLE_FROM,
  to: 'you@example.com',
  subject: 'Hello from Neuron',
  attempts: 1,
  providerMessageId: '4ef9a417-02e9-4d39-ad75-9611e0fcc33c',
  lastError: null,
  templateId: null,
  createdAt: '2026-12-01T09:30:00.120Z',
  sentAt: '2026-12-01T09:30:00.870Z',
  events: [
    { type: 'queued', attempt: 0, error: null, createdAt: '2026-12-01T09:30:00.120Z' },
    { type: 'sent', attempt: 1, error: null, createdAt: '2026-12-01T09:30:00.870Z' },
  ],
};

/** What `GET /v1/emails/:id` returns for an email that was sent on its second attempt. */
export const EXAMPLE_RETRIED_EMAIL = {
  ...EXAMPLE_SENT_EMAIL,
  to: 'ada@example.com',
  subject: 'Reset your Acme password',
  attempts: 2,
  templateId: 'password-reset',
  sentAt: '2026-12-01T09:31:33.410Z',
  events: [
    { type: 'queued', attempt: 0, error: null, createdAt: '2026-12-01T09:30:00.120Z' },
    {
      type: 'attempt_failed',
      attempt: 1,
      error: 'Resend did not answer within 30000ms',
      createdAt: '2026-12-01T09:30:30.940Z',
    },
    { type: 'sent', attempt: 2, error: null, createdAt: '2026-12-01T09:31:33.410Z' },
  ],
};

/**
 * Formats a value as indented JSON, for a response example.
 *
 * @param value - The value (unknown).
 * @returns string - The JSON, indented by two spaces.
 */
export function json(value: unknown): string {
  return JSON.stringify(value, null, 2);
}
