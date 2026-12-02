import type { Metadata } from 'next';
import Link from 'next/link';
import { CodeBlock, DocHeading, FieldList } from '@/components/docs/doc-blocks';
import { json } from '@/lib/docs-examples';

export const metadata: Metadata = { title: 'Errors' };

/** Every status code the API answers with, what it means, and whether to retry. */
const STATUS_CODES: { status: string; meaning: string; retry: boolean }[] = [
  {
    status: '400 Bad Request',
    meaning: 'The request is invalid. The message says why.',
    retry: false,
  },
  {
    status: '401 Unauthorized',
    meaning: 'The API key is missing, unknown or revoked.',
    retry: false,
  },
  {
    status: '404 Not Found',
    meaning: 'There’s no such email in your account, or no such endpoint.',
    retry: false,
  },
  {
    status: '409 Conflict',
    meaning: 'Another request with the same Idempotency-Key is still being handled.',
    retry: true,
  },
  { status: '413 Payload Too Large', meaning: 'The body is larger than 1 MB.', retry: false },
  {
    status: '422 Unprocessable Entity',
    meaning: 'The Idempotency-Key was already used with a different body.',
    retry: false,
  },
  {
    status: '429 Too Many Requests',
    meaning: 'A rate limit or the daily quota is used up. Wait for Retry-After.',
    retry: true,
  },
  {
    status: '500 Internal Server Error',
    meaning: 'Something went wrong in Neuron.',
    retry: true,
  },
  {
    status: '503 Service Unavailable',
    meaning: 'The email couldn’t be queued, and won’t be sent.',
    retry: true,
  },
];

/** The error body and the status codes. */
export default function ErrorsPage() {
  return (
    <article className="prose">
      <p className="eyebrow">Reference</p>
      <h1>Errors</h1>
      <p className="lead">
        Neuron uses HTTP status codes: <code>2xx</code> worked, <code>4xx</code> means the request
        needs changing, and <code>5xx</code> means a problem on Neuron’s side.
      </p>

      <DocHeading id="error-body">The error body</DocHeading>
      <p>Every error has the same JSON body:</p>
      <CodeBlock
        title="Response · 400"
        code={json({
          message: ['to must be a valid email address', 'property cc should not exist'],
          error: 'Bad Request',
          statusCode: 400,
        })}
      />
      <FieldList
        fields={[
          {
            name: 'message',
            type: 'string | string[]',
            description:
              'What went wrong, written for people. A list when the body has several problems, so you can fix them all at once.',
          },
          { name: 'error', type: 'string', description: 'The status code’s name.' },
          { name: 'statusCode', type: 'number', description: 'The HTTP status code.' },
        ]}
      />
      <p>
        Messages may be reworded, so show them or log them, but decide what to do from{' '}
        <code>statusCode</code>.
      </p>

      <DocHeading id="status-codes">Status codes</DocHeading>
      <div className="table-wrap">
        <table className="table">
          <thead>
            <tr>
              <th scope="col">Status</th>
              <th scope="col">Meaning</th>
              <th scope="col">Retry?</th>
            </tr>
          </thead>
          <tbody>
            {STATUS_CODES.map((row) => (
              <tr key={row.status}>
                <td className="nowrap">
                  <code>{row.status}</code>
                </td>
                <td>{row.meaning}</td>
                <td>{row.retry ? 'Yes' : 'No'}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <DocHeading id="retrying">Retrying</DocHeading>
      <ul>
        <li>
          Retry network errors, <code>409</code>, <code>429</code>, <code>500</code> and{' '}
          <code>503</code>. Wait between tries, longer each time (for example 1, 2, then 4 seconds),
          and after a <code>429</code> wait at least <code>Retry-After</code> seconds.
        </li>
        <li>
          Send the same <Link href="/docs/idempotency">Idempotency-Key</Link> with every retry of an
          email, so it’s never sent twice.
        </li>
        <li>
          Don’t retry other <code>4xx</code> responses: they fail the same way until the request
          changes.
        </li>
      </ul>
      <p>
        These are errors with the request. Delivery problems after a <code>202</code> are retried by
        Neuron itself and show up in the email’s{' '}
        <Link href="/docs/emails/retrieve#statuses">status</Link>.
      </p>
    </article>
  );
}
