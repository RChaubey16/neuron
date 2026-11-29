export {
  MESSAGE_STATUSES,
  TERMINAL_MESSAGE_STATUSES,
  canTransitionMessageStatus,
  isMessageStatus,
  isTerminalMessageStatus,
} from './message-status.js';
export type { MessageStatus } from './message-status.js';
export { MESSAGE_EVENT_TYPES } from './message-event.js';
export type { MessageEventType } from './message-event.js';
export {
  EMAIL_QUEUE,
  EMAIL_RETRY_BACKOFF,
  EMAIL_SEND_ATTEMPTS,
  MAINTENANCE_QUEUE,
  PURGE_IDEMPOTENCY_KEYS_JOB,
  SEND_EMAIL_JOB,
} from './email-queue.js';
export type { SendEmailJobData } from './email-queue.js';
export {
  CODE_PATTERN,
  MAX_URL_LENGTH,
  MINUTES_RANGE,
  TEMPLATE_IDS,
  TEMPLATE_VARIABLES,
  checkTemplateVariables,
  isTemplateId,
} from './templates.js';
export type {
  TemplateId,
  TemplateVariables,
  TemplateVariablesCheck,
  VariableKind,
  VariableSpec,
} from './templates.js';
export {
  DASHBOARD_REQUEST_HEADER,
  DEFAULT_MESSAGE_PAGE_SIZE,
  MAX_MESSAGE_PAGE_SIZE,
  SESSION_COOKIE,
} from './dashboard.js';
export type {
  ApiKeyView,
  CreatedApiKey,
  MessageDetail,
  MessageEventView,
  MessagePage,
  MessageSummary,
  SessionUser,
} from './dashboard.js';
