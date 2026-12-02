import type { Metadata } from 'next';
import Link from 'next/link';
import { CodeTabs } from '@/components/docs/code-tabs';
import { Callout, CodeBlock, DocHeading } from '@/components/docs/doc-blocks';
import { getConfig } from '@/lib/config';
import { API_KEY_ENV, codeSamples } from '@/lib/docs';
import { EXAMPLE_EMAIL_ID, EXAMPLE_SENT_EMAIL, json } from '@/lib/docs-examples';

export const metadata: Metadata = { title: 'Quickstart' };

/** Create a key, check it, send an email and follow it, step by step. */
export default function QuickstartPage() {
  const { apiPublicUrl } = getConfig();

  return (
    <article className="prose">
      <p className="eyebrow">Getting started</p>
      <h1>Quickstart</h1>
      <p className="lead">
        Create an API key, send your first email and check that it was delivered.
      </p>

      <DocHeading id="create-a-key">1. Create an API key</DocHeading>
      <ol>
        <li>
          <Link href="/sign-in">Sign in to the dashboard</Link> with Google. Access is by
          invitation: your Google account must be on Neuron’s list of allowed accounts.
        </li>
        <li>
          Open <Link href="/api-keys">API keys</Link>, give the key a name that says where it will
          be used (for example <code>production server</code>), and choose{' '}
          <strong>Create key</strong>.
        </li>
        <li>
          Copy the key. It starts with <code>nrn_</code> and is shown only once: Neuron stores a
          hash of it, not the key itself. If you lose it, create a new one and revoke the old one.
        </li>
      </ol>

      <DocHeading id="store-the-key">2. Store the key</DocHeading>
      <p>
        Keep the key in an environment variable on your server, not in your code. The examples in
        these docs read it from <code>{API_KEY_ENV}</code>:
      </p>
      <CodeBlock title="Terminal" code={`export ${API_KEY_ENV}="nrn_..."`} />
      <Callout tone="warning">
        <p>
          Anyone with the key can send email as you. Never put it in a browser or mobile app, and
          never commit it. If it leaks, revoke it in the dashboard; it stops working at once.
        </p>
      </Callout>

      <DocHeading id="check-the-key">3. Check the key</DocHeading>
      <p>
        <code>GET /v1/me</code> tells you which key and account a request is using. It’s a quick way
        to check your setup before sending anything:
      </p>
      <CodeTabs samples={codeSamples({ method: 'GET', baseUrl: apiPublicUrl, path: '/v1/me' })} />
      <CodeBlock
        title="Response · 200"
        code={json({
          apiKey: {
            id: '0193a5b8-2c1d-7e4f-8a6b-3d9c0e1f2a4b',
            name: 'production server',
            prefix: 'nrn_Xk3pQ9vL',
          },
          user: { id: '0193a4f0-11aa-7b3c-9d8e-6f5a4b3c2d1e', email: 'you@example.com' },
        })}
      />

      <DocHeading id="send-an-email">4. Send an email</DocHeading>
      <p>
        Send <code>POST /v1/emails</code> with a recipient, a subject and the HTML. Try it with your
        own address:
      </p>
      <CodeTabs
        samples={codeSamples({
          method: 'POST',
          baseUrl: apiPublicUrl,
          path: '/v1/emails',
          body: {
            to: 'you@example.com',
            subject: 'Hello from Neuron',
            html: '<p>It works!</p>',
          },
        })}
      />
      <p>
        Neuron answers <code>202 Accepted</code>: the email is stored and queued, and will be sent
        within seconds. Keep the <code>id</code>; you need it to check on the email.
      </p>
      <CodeBlock title="Response · 202" code={json({ id: EXAMPLE_EMAIL_ID, status: 'queued' })} />

      <DocHeading id="check-delivery">5. Check delivery</DocHeading>
      <CodeTabs
        samples={codeSamples({
          method: 'GET',
          baseUrl: apiPublicUrl,
          path: `/v1/emails/${EXAMPLE_EMAIL_ID}`,
        })}
      />
      <p>
        When <code>status</code> is <code>sent</code>, the email provider has accepted it. The{' '}
        <code>events</code> list shows every step. You can see the same thing, with the email
        itself, in the dashboard’s <Link href="/messages">message log</Link>.
      </p>
      <CodeBlock title="Response · 200" code={json(EXAMPLE_SENT_EMAIL)} />

      <DocHeading id="next-steps">Next steps</DocHeading>
      <ul>
        <li>
          Use a <Link href="/docs/emails/templates">template</Link> instead of writing HTML for
          common emails such as password resets and verification codes.
        </li>
        <li>
          Add an <Link href="/docs/idempotency">Idempotency-Key</Link>, so retrying a request after
          a network error never sends the email twice.
        </li>
        <li>
          Read the <Link href="/docs/rate-limits">rate limits</Link> before sending in bulk.
        </li>
      </ul>
    </article>
  );
}
