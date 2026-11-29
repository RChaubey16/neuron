import type { MessageDetail } from '@neuron/core';
import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { EmailPreview } from '@/components/email-preview';
import { StatusBadge } from '@/components/status-badge';
import { ApiError, api } from '@/lib/api';
import { EVENT_LABELS, formatDateTime } from '@/lib/format';

export const metadata: Metadata = { title: 'Message · Neuron' };

/** One message: its details, its timeline of attempts, and the email as sent. */
export default async function MessagePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;

  let message: MessageDetail;
  try {
    message = await api<MessageDetail>(`/messages/${encodeURIComponent(id)}`);
  } catch (error) {
    // An unknown ID, someone else's message, or one that isn't a UUID.
    if (error instanceof ApiError && (error.status === 404 || error.status === 400)) notFound();
    throw error;
  }

  const details: [string, string][] = [
    ['To', message.to],
    ['From', message.from],
    ['Template', message.templateId ?? 'Raw HTML'],
    ['API key', `${message.apiKey.name} (${message.apiKey.prefix}…)`],
    ['Attempts', String(message.attempts)],
    ['Created', formatDateTime(message.createdAt)],
    ['Sent', formatDateTime(message.sentAt)],
    ['Provider ID', message.providerMessageId ?? '—'],
    ['Message ID', message.id],
  ];

  return (
    <section>
      <p className="breadcrumb">
        <Link href="/messages">Messages</Link>
      </p>
      <div className="page-heading">
        <h1 className="subject">{message.subject}</h1>
        <StatusBadge status={message.status} />
      </div>

      {message.lastError ? (
        <p className="notice notice-error">
          <strong>{message.status === 'failed' ? 'Failed: ' : 'Last attempt failed: '}</strong>
          {message.lastError}
        </p>
      ) : null}

      <div className="detail-grid">
        <div className="card">
          <h2>Details</h2>
          <dl className="details">
            {details.map(([term, value]) => (
              <div key={term}>
                <dt>{term}</dt>
                <dd>{value}</dd>
              </div>
            ))}
          </dl>
        </div>

        <div className="card">
          <h2>Timeline</h2>
          {message.events.length === 0 ? (
            <p className="muted">No events: this message was sent before Neuron recorded them.</p>
          ) : (
            <ol className="timeline">
              {message.events.map((event, index) => (
                <li key={index} className={`timeline-item timeline-${event.type}`}>
                  <span className="timeline-label">
                    {EVENT_LABELS[event.type]}
                    {event.attempt > 0 ? ` (attempt ${event.attempt})` : ''}
                  </span>
                  <span className="muted">{formatDateTime(event.createdAt)}</span>
                  {event.error ? <span className="timeline-error">{event.error}</span> : null}
                </li>
              ))}
            </ol>
          )}
        </div>
      </div>

      <div className="card">
        <h2>Email</h2>
        <EmailPreview html={message.html} title={`The email “${message.subject}”`} />
        {message.text ? (
          <details className="text-version">
            <summary>Plain-text version</summary>
            <pre>{message.text}</pre>
          </details>
        ) : null}
      </div>
    </section>
  );
}
