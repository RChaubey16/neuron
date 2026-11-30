import { MESSAGE_STATUSES, type MessagePage, type MessageStatus } from '@neuron/core';
import type { Metadata } from 'next';
import Link from 'next/link';
import { Suspense } from 'react';
import { ListSkeleton } from '@/components/page-skeleton';
import { StatusBadge } from '@/components/status-badge';
import { api } from '@/lib/api';
import { DISPLAY_TIME_ZONE_LABEL, formatShortDateTime, STATUS_LABELS } from '@/lib/format';

export const metadata: Metadata = { title: 'Messages · Neuron' };

/**
 * Reads one query parameter as a single string.
 *
 * @param value - The parameter's value (string | string[] | undefined).
 * @returns string | undefined - The first value, if any.
 */
function first(value: string | string[] | undefined): string | undefined {
  return Array.isArray(value) ? value[0] : value;
}

/**
 * Builds a link to the message log with a status filter and cursor.
 *
 * @param status - The status to filter by, if any (MessageStatus | undefined).
 * @param before - The cursor for older messages, if any (string | undefined, optional).
 * @returns string - The path with its query string.
 */
function logHref(status: MessageStatus | undefined, before?: string): string {
  const query = new URLSearchParams();
  if (status) query.set('status', status);
  if (before) query.set('before', before);
  const text = query.toString();
  return text ? `/messages?${text}` : '/messages';
}

/** The message log: every email the user's keys sent, newest first, with a status filter. */
export default async function MessagesPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const params = await searchParams;
  const requested = first(params['status']);
  const status = MESSAGE_STATUSES.find((s) => s === requested);
  const before = first(params['before']);

  return (
    <section>
      <div className="page-heading">
        <h1>Messages</h1>
        <nav className="filters" aria-label="Filter by status">
          <Link
            href={logHref(undefined)}
            className="filter"
            aria-current={status ? undefined : 'page'}
          >
            All
          </Link>
          {MESSAGE_STATUSES.map((s) => (
            <Link
              key={s}
              href={logHref(s)}
              className="filter"
              aria-current={status === s ? 'page' : undefined}
            >
              {STATUS_LABELS[s]}
            </Link>
          ))}
        </nav>
      </div>

      {/* Keyed by the filter and cursor, so each change shows the placeholder
          straight away while the filters above update; without a key, the
          old rows would stay on screen until the new ones arrive. */}
      <Suspense key={`${status ?? ''}|${before ?? ''}`} fallback={<ListSkeleton />}>
        <MessageList status={status} before={before} />
      </Suspense>
    </section>
  );
}

/**
 * Loads one page of the log from the API and shows it as a table, with the
 * links to newer and older pages. Rendered inside the page's Suspense
 * boundary, so the heading and filters don't wait for it.
 *
 * @param params - The status filter and cursor ({ status?: MessageStatus; before?: string }).
 * @returns Promise<JSX.Element> - The table, or a message when the page is empty.
 * @throws ApiError - When the API refuses or can't be reached; the error page shows it.
 */
async function MessageList({ status, before }: { status?: MessageStatus; before?: string }) {
  const query = new URLSearchParams();
  if (status) query.set('status', status);
  if (before) query.set('before', before);
  const page = await api<MessagePage>(`/messages${query.size > 0 ? `?${query}` : ''}`);

  return (
    <>
      {page.messages.length === 0 ? (
        <div className="card empty">
          <p>
            {before
              ? 'No older messages.'
              : status
                ? `No ${STATUS_LABELS[status].toLowerCase()} messages.`
                : 'No messages yet.'}
          </p>
          {!before && !status ? (
            <p className="muted">
              Create an <Link href="/api-keys">API key</Link> and send an email with{' '}
              <code>POST /v1/emails</code>; it shows up here.
            </p>
          ) : null}
        </div>
      ) : (
        <div className="card table-card">
          <table className="table">
            <thead>
              <tr>
                <th scope="col">Status</th>
                <th scope="col">To</th>
                <th scope="col">Subject</th>
                <th scope="col">Template</th>
                <th scope="col">Key</th>
                <th scope="col">Created ({DISPLAY_TIME_ZONE_LABEL})</th>
              </tr>
            </thead>
            <tbody>
              {page.messages.map((message) => (
                <tr key={message.id}>
                  <td>
                    <StatusBadge status={message.status} />
                  </td>
                  <td className="cell-strong">{message.to}</td>
                  <td className="cell-subject">
                    <Link href={`/messages/${message.id}`} className="row-link">
                      {message.subject}
                    </Link>
                  </td>
                  <td className="muted">{message.templateId ?? 'HTML'}</td>
                  <td className="muted">{message.apiKey.name}</td>
                  <td className="muted nowrap">{formatShortDateTime(message.createdAt)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <div className="pager">
        {before ? (
          <Link href={logHref(status)} className="button">
            Newest
          </Link>
        ) : null}
        {page.nextCursor ? (
          <Link href={logHref(status, page.nextCursor)} className="button">
            Older
          </Link>
        ) : null}
      </div>
    </>
  );
}
