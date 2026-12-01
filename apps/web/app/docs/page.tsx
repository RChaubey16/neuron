import type { Metadata } from 'next';
import Link from 'next/link';
import { CodeBlock, DocHeading } from '@/components/docs/doc-blocks';
import { getConfig } from '@/lib/config';

export const metadata: Metadata = { title: { absolute: 'Neuron docs' } };

/** Where to go from the introduction. */
const NEXT_STEPS = [
  {
    href: '/docs/quickstart',
    title: 'Quickstart',
    text: 'Create a key and send your first email in five minutes.',
  },
  {
    href: '/docs/authentication',
    title: 'Authentication',
    text: 'How API keys work, and how to keep them safe.',
  },
  {
    href: '/docs/emails/send',
    title: 'Send an email',
    text: 'Every field of POST /v1/emails, with raw HTML or a template.',
  },
  {
    href: '/docs/emails/templates',
    title: 'Templates',
    text: 'Ready-made emails for welcomes, password resets and codes.',
  },
];

/** The docs' first page: what Neuron does, the base URL and the conventions. */
export default function DocsIntroductionPage() {
  const { apiPublicUrl } = getConfig();

  return (
    <article className="prose">
      <p className="eyebrow">Getting started</p>
      <h1>Neuron API</h1>
      <p className="lead">
        Neuron sends your app’s emails. You make one HTTP request; Neuron queues the email, sends
        it, retries when the provider has a problem, and keeps a record of every attempt that you
        can check from the API or the dashboard.
      </p>

      <div className="doc-cards">
        {NEXT_STEPS.map((step) => (
          <Link key={step.href} href={step.href} className="doc-card">
            <strong>{step.title}</strong>
            <span>{step.text}</span>
          </Link>
        ))}
      </div>

      <DocHeading id="how-it-works">How it works</DocHeading>
      <ol>
        <li>
          You create an API key in the <Link href="/api-keys">dashboard</Link>.
        </li>
        <li>
          Your server sends <code>POST /v1/emails</code> with the recipient and either your own HTML
          or one of Neuron’s <Link href="/docs/emails/templates">templates</Link>. Neuron answers{' '}
          <code>202 Accepted</code> straight away with the email’s ID.
        </li>
        <li>
          In the background, Neuron sends the email. If the provider fails, it tries again, up to 5
          attempts over about 15 minutes.
        </li>
        <li>
          You follow the email with <code>GET /v1/emails/:id</code>, or in the dashboard’s message
          log.
        </li>
      </ol>

      <DocHeading id="base-url">Base URL</DocHeading>
      <p>Every endpoint is under this address, and every request must use HTTPS:</p>
      <CodeBlock title="Base URL" code={apiPublicUrl} />

      <DocHeading id="conventions">Conventions</DocHeading>
      <ul>
        <li>
          Requests and responses are JSON. Send <code>Content-Type: application/json</code> with a
          body.
        </li>
        <li>
          Endpoints are versioned in the path (<code>/v1</code>). Fields may be added to responses
          within a version, so ignore fields you don’t know.
        </li>
        <li>
          IDs are UUIDs. Times are ISO 8601 strings in UTC, e.g.{' '}
          <code>2026-12-01T09:30:00.000Z</code>.
        </li>
        <li>
          Errors have the same shape everywhere: see <Link href="/docs/errors">Errors</Link>.
        </li>
        <li>
          Call the API from your server. Browsers are blocked by CORS, and a key in browser code
          would be visible to anyone.
        </li>
      </ul>

      <DocHeading id="endpoints">Endpoints</DocHeading>
      <div className="table-wrap">
        <table className="table">
          <thead>
            <tr>
              <th scope="col">Endpoint</th>
              <th scope="col">What it does</th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <td className="nowrap">
                <code>POST /v1/emails</code>
              </td>
              <td>
                <Link href="/docs/emails/send">Send an email</Link>
              </td>
            </tr>
            <tr>
              <td className="nowrap">
                <code>GET /v1/emails/:id</code>
              </td>
              <td>
                <Link href="/docs/emails/retrieve">Get an email’s status and timeline</Link>
              </td>
            </tr>
            <tr>
              <td className="nowrap">
                <code>GET /v1/me</code>
              </td>
              <td>
                <Link href="/docs/authentication#check-a-key">Check which key you’re using</Link>
              </td>
            </tr>
          </tbody>
        </table>
      </div>
    </article>
  );
}
