/**
 * Steps in a message's timeline, as decided in docs/neuron-phase-1-plan.md.
 * Every send attempt records exactly one of `attempt_failed`, `sent` or `failed`.
 *
 * - `queued`:         the API accepted the message and queued it.
 * - `attempt_failed`: a send attempt failed and will be retried.
 * - `sent`:           the provider accepted the email.
 * - `failed`:         the message won't be sent: retries ran out, the error
 *                     was permanent, or it couldn't be queued.
 */
export const MESSAGE_EVENT_TYPES = ['queued', 'attempt_failed', 'sent', 'failed'] as const;

export type MessageEventType = (typeof MESSAGE_EVENT_TYPES)[number];
