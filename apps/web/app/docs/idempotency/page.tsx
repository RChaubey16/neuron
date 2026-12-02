import type { Metadata } from 'next';
import Link from 'next/link';
import { CodeTabs } from '@/components/docs/code-tabs';
import { Callout, CodeBlock, DocHeading } from '@/components/docs/doc-blocks';
import { getConfig } from '@/lib/config';
import { codeSamples } from '@/lib/docs';
import { EXAMPLE_EMAIL_ID, json } from '@/lib/docs-examples';

export const metadata: Metadata = { title: 'Idempotency' };

/** How `Idempotency-Key` makes retrying a send safe. */
export default function IdempotencyPage() {
  const { apiPublicUrl } = getConfig();

  return (
    <article className="prose">
      <p className="eyebrow">Reference</p>
      <h1>Idempotency</h1>
      <p className="lead">
        Retry a send safely: with an <code>Idempotency-Key</code>, the same request never sends the
        same email twice.
      </p>

      <DocHeading id="why">Why it matters</DocHeading>
      <p>
        If a request times out or the connection drops, you can’t tell whether Neuron received it.
        Retrying without a key could send the email twice; not retrying could send it never. With a
        key, you can always retry: if the first request got through, the retry returns its response
        and nothing new is sent.
      </p>

      <DocHeading id="sending-a-key">Sending a key</DocHeading>
      <p>
        Add the <code>Idempotency-Key</code> header to <code>POST /v1/emails</code>. Use a value
        that identifies this one email in your app, so a retry naturally sends the same value: for
        example <code>welcome-user-8812</code>, or a UUID you store with the email before sending.
      </p>
      <CodeTabs
        samples={codeSamples({
          method: 'POST',
          baseUrl: apiPublicUrl,
          path: '/v1/emails',
          headers: { 'Idempotency-Key': 'welcome-user-8812' },
          body: {
            to: 'ada@example.com',
            templateId: 'welcome',
            variables: { productName: 'Acme', name: 'Ada' },
          },
        })}
      />
      <p>
        A key is 1 to 255 printable ASCII characters, with no spaces. Anything else is refused with
        400.
      </p>

      <DocHeading id="what-happens">What happens on a repeat</DocHeading>
      <div className="table-wrap">
        <table className="table">
          <thead>
            <tr>
              <th scope="col">The repeat has…</th>
              <th scope="col">Neuron answers</th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <td>The same key and the same body</td>
              <td>
                <code>202</code> with the first email’s ID and{' '}
                <code>Idempotent-Replayed: true</code>. Nothing is sent, and the daily quota isn’t
                used.
              </td>
            </tr>
            <tr>
              <td>The same key and a different body</td>
              <td>
                <code>422</code>: the key belongs to another email. Use a new key for a new email.
              </td>
            </tr>
            <tr>
              <td>The same key while the first request is still running</td>
              <td>
                <code>409</code>. Try again in a moment.
              </td>
            </tr>
          </tbody>
        </table>
      </div>
      <CodeBlock
        title="Response · 202 · Idempotent-Replayed: true"
        code={json({ id: EXAMPLE_EMAIL_ID, status: 'queued' })}
      />
      <p>
        The replayed body is the first response’s, so <code>status</code> is <code>queued</code>{' '}
        even if the email has been sent since. <Link href="/docs/emails/retrieve">Retrieve</Link>{' '}
        the email for its current status.
      </p>

      <DocHeading id="rules">Rules</DocHeading>
      <ul>
        <li>Keys are remembered for 24 hours. After that, the same key sends a new email.</li>
        <li>
          Keys belong to the API key that sent them: two of your API keys can use the same value
          without clashing.
        </li>
        <li>
          “The same body” compares what decides the email: the recipient, subject, HTML and text, or
          the template and its variables. Changing the order of the variables doesn’t make a
          different body.
        </li>
        <li>
          A request that failed with <code>503</code> releases its key, so retrying with the same
          key sends the email.
        </li>
      </ul>
      <Callout>
        <p>
          Retry on network errors, <code>409</code>, <code>429</code> (after{' '}
          <code>Retry-After</code>), <code>503</code> and other <code>5xx</code> responses, always
          with the same key. Don’t retry other <code>4xx</code> responses: they fail the same way
          every time. See <Link href="/docs/errors#retrying">Errors</Link>.
        </p>
      </Callout>
    </article>
  );
}
