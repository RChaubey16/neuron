import type { Metadata } from 'next';
import Link from 'next/link';
import { CodeBlock, DocHeading, FieldList } from '@/components/docs/doc-blocks';
import { json } from '@/lib/docs-examples';

export const metadata: Metadata = { title: 'Rate limits' };

/** Retrying a request when it gets 429, in Node.js. */
const RETRY_EXAMPLE = `// Calls send() again after a 429, waiting as long as Retry-After says.
// send() makes the request, e.g. () => fetch(url, { method: 'POST', ... }).
async function withRetry(send, tries = 3) {
  for (let attempt = 1; ; attempt++) {
    const response = await send();
    if (response.status !== 429 || attempt === tries) return response;
    const seconds = Number(response.headers.get('Retry-After') ?? 1);
    await new Promise((resolve) => setTimeout(resolve, seconds * 1000));
  }
}`;

/** The limits, the headers that report them, and what to do on 429. */
export default function RateLimitsPage() {
  return (
    <article className="prose">
      <p className="eyebrow">Reference</p>
      <h1>Rate limits</h1>
      <p className="lead">
        Limits keep one client from slowing down everyone else. Every response tells you where you
        stand, so you can slow down before you hit them.
      </p>

      <DocHeading id="limits">Limits</DocHeading>
      <div className="table-wrap">
        <table className="table">
          <thead>
            <tr>
              <th scope="col">Limit</th>
              <th scope="col">Applies to</th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <td className="nowrap">60 requests a minute</td>
              <td>
                Each API key, over a sliding minute. Every <code>/v1</code> request counts,
                including <code>GET</code>s.
              </td>
            </tr>
            <tr>
              <td className="nowrap">500 emails a day</td>
              <td>
                Your account, across all its keys. The day is a UTC day: the quota resets at
                midnight UTC.
              </td>
            </tr>
            <tr>
              <td className="nowrap">300 requests a minute</td>
              <td>Each IP address, across every key and endpoint.</td>
            </tr>
            <tr>
              <td className="nowrap">20 invalid keys a minute</td>
              <td>
                Each IP address. Past it, the address is refused for the rest of the minute, even
                with a valid key.
              </td>
            </tr>
          </tbody>
        </table>
      </div>
      <p>
        The daily quota counts emails accepted. A request refused with 400, 422 or 503, or a replay
        of an earlier request with the same <Link href="/docs/idempotency">Idempotency-Key</Link>,
        doesn’t use any of it.
      </p>

      <DocHeading id="headers">Headers</DocHeading>
      <p>
        Every <code>/v1</code> response reports your key’s per-minute limit:
      </p>
      <FieldList
        fields={[
          {
            name: 'RateLimit-Limit',
            type: 'number',
            description: 'How many requests the limit allows.',
          },
          {
            name: 'RateLimit-Remaining',
            type: 'number',
            description: 'How many are left now.',
          },
          {
            name: 'RateLimit-Reset',
            type: 'number',
            description: 'Seconds until a request is free again.',
          },
        ]}
      />

      <DocHeading id="when-you-hit-a-limit">When you hit a limit</DocHeading>
      <p>
        The request is refused with <code>429 Too Many Requests</code>. The <code>Retry-After</code>{' '}
        header says how many seconds to wait, the <code>RateLimit-*</code> headers describe the
        limit that was hit, and the message says which one it was:
      </p>
      <CodeBlock
        title="Response · 429 · Retry-After: 12"
        code={json({
          message: 'Too many requests for this API key. Try again in 12 seconds.',
          error: 'Too Many Requests',
          statusCode: 429,
        })}
      />
      <p>
        Wait for <code>Retry-After</code>, then retry with the same{' '}
        <Link href="/docs/idempotency">Idempotency-Key</Link>. When the daily quota is used up,{' '}
        <code>Retry-After</code> is the time until midnight UTC.
      </p>
      <CodeBlock title="Node.js" code={RETRY_EXAMPLE} />
    </article>
  );
}
