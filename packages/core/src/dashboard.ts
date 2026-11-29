/**
 * The contract between the dashboard and the API's session-authenticated routes.
 */

import type { MessageEventType } from './message-event.js';
import type { MessageStatus } from './message-status.js';

/** The cookie holding a signed-in dashboard session. */
export const SESSION_COOKIE = 'neuron_session';

/**
 * Header the dashboard sends on every request that changes something (POST,
 * PUT, PATCH, DELETE) with a session. The API refuses such requests without it.
 *
 * It protects against cross-site request forgery: the session cookie is
 * SameSite=Lax, which still sends it from other subdomains of the same site,
 * but a browser can't add a custom header to a cross-origin request unless the
 * API's CORS allows that origin, and it only allows the dashboard.
 */
export const DASHBOARD_REQUEST_HEADER = 'X-Neuron-Dashboard';

/*
 * Response shapes of the dashboard's API routes. `D` is the date type: `Date`
 * in the API, and `string` (ISO 8601) in the dashboard, which reads JSON.
 */

/** The signed-in user, from `GET /auth/me`. */
export interface SessionUser {
  id: string;
  email: string;
  name: string | null;
  avatarUrl: string | null;
}

/** An API key as the dashboard lists it, from `GET /api-keys`. */
export interface ApiKeyView<D = string> {
  id: string;
  name: string;
  /** The first characters of the key, to tell keys apart. */
  prefix: string;
  createdAt: D;
  lastUsedAt: D | null;
  revokedAt: D | null;
}

/** A newly created key, from `POST /api-keys`: the only time the full key is returned. */
export interface CreatedApiKey<D = string> extends ApiKeyView<D> {
  key: string;
}

/** One row of the message log, from `GET /messages`. */
export interface MessageSummary<D = string> {
  id: string;
  to: string;
  subject: string;
  status: MessageStatus;
  templateId: string | null;
  attempts: number;
  createdAt: D;
  sentAt: D | null;
  /** The key that sent it. Revoked keys are kept, so this is always there. */
  apiKey: { id: string; name: string; prefix: string };
}

/** A page of the message log, newest first. */
export interface MessagePage<D = string> {
  messages: MessageSummary<D>[];
  /** Pass as `before` to get the next (older) page, or null on the last page. */
  nextCursor: string | null;
}

/** One step in a message's timeline. */
export interface MessageEventView<D = string> {
  type: MessageEventType;
  attempt: number;
  error: string | null;
  createdAt: D;
}

/** A message with its content and timeline, from `GET /messages/:id`. */
export interface MessageDetail<D = string> extends MessageSummary<D> {
  from: string;
  providerMessageId: string | null;
  lastError: string | null;
  html: string;
  text: string | null;
  events: MessageEventView<D>[];
}

/** Most messages one page of the log can hold. */
export const MAX_MESSAGE_PAGE_SIZE = 100;
/** Messages per page when the dashboard doesn't ask for a number. */
export const DEFAULT_MESSAGE_PAGE_SIZE = 25;
