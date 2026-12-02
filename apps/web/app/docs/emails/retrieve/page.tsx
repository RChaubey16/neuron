import type { Metadata } from 'next';
import Link from 'next/link';
import { CodeTabs } from '@/components/docs/code-tabs';
import { Callout, CodeBlock, DocHeading, Endpoint, FieldList } from '@/components/docs/doc-blocks';
import { getConfig } from '@/lib/config';
import { codeSamples } from '@/lib/docs';
import { EXAMPLE_EMAIL_ID, EXAMPLE_RETRIED_EMAIL, json } from '@/lib/docs-examples';

export const metadata: Metadata = { title: 'Retrieve an email' };

/** `GET /v1/emails/:id`: an email's status, attempts and timeline. */
export default function RetrieveEmailPage() {
  const { apiPublicUrl } = getConfig();

  return (
    <article className="prose">
      <p className="eyebrow">Emails</p>
      <h1>Retrieve an email</h1>
      <Endpoint method="GET" path="/v1/emails/:id" />
      <p className="lead">
        Returns an email’s delivery status, its attempts and a timeline of what happened to it. The
        email’s body isn’t returned.
      </p>

      <CodeTabs
        samples={codeSamples({
          method: 'GET',
          baseUrl: apiPublicUrl,
          path: `/v1/emails/${EXAMPLE_EMAIL_ID}`,
        })}
      />

      <DocHeading id="path">Path parameters</DocHeading>
      <FieldList
        fields={[
          {
            name: 'id',
            type: 'string',
            required: true,
            description: (
              <>
                The email’s ID, from the response of{' '}
                <Link href="/docs/emails/send">POST /v1/emails</Link>.
              </>
            ),
          },
        ]}
      />
      <p>
        Any of your API keys can read any of your emails. Another account’s email answers 404, the
        same as an ID that doesn’t exist.
      </p>

      <DocHeading id="response">Response</DocHeading>
      <p>This email’s first attempt timed out, and the second one, a minute later, worked:</p>
      <CodeBlock title="Response · 200" code={json(EXAMPLE_RETRIED_EMAIL)} />
      <FieldList
        fields={[
          { name: 'id', type: 'string', description: 'The email’s ID.' },
          {
            name: 'status',
            type: 'string',
            description: (
              <>
                <code>queued</code>, <code>sending</code>, <code>sent</code> or <code>failed</code>.
                See <a href="#statuses">Statuses</a>.
              </>
            ),
          },
          { name: 'from', type: 'string', description: 'The sender address it was sent from.' },
          { name: 'to', type: 'string', description: 'The recipient.' },
          {
            name: 'subject',
            type: 'string',
            description: 'The subject, including one a template wrote.',
          },
          {
            name: 'attempts',
            type: 'number',
            description: 'How many send attempts have been made so far, up to 5.',
          },
          {
            name: 'providerMessageId',
            type: 'string | null',
            description:
              'The email provider’s ID for the email once it’s sent, for looking it up with the provider.',
          },
          {
            name: 'lastError',
            type: 'string | null',
            description: (
              <>
                Why the last attempt failed. Cleared when the email is <code>sent</code>.
              </>
            ),
          },
          {
            name: 'templateId',
            type: 'string | null',
            description: 'The template the email was built from, or null for your own HTML.',
          },
          { name: 'createdAt', type: 'string', description: 'When Neuron accepted the email.' },
          {
            name: 'sentAt',
            type: 'string | null',
            description: 'When the provider accepted the email.',
          },
          {
            name: 'events',
            type: 'object[]',
            description: (
              <>
                The timeline, oldest first. See <a href="#events">Events</a>.
              </>
            ),
          },
        ]}
      />

      <DocHeading id="statuses">Statuses</DocHeading>
      <div className="table-wrap">
        <table className="table">
          <thead>
            <tr>
              <th scope="col">Status</th>
              <th scope="col">Meaning</th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <td>
                <span className="badge badge-queued">queued</span>
              </td>
              <td>Accepted and waiting to be sent.</td>
            </tr>
            <tr>
              <td>
                <span className="badge badge-sending">sending</span>
              </td>
              <td>
                Being sent, or waiting for its next attempt after one failed. <code>lastError</code>{' '}
                says why.
              </td>
            </tr>
            <tr>
              <td>
                <span className="badge badge-sent">sent</span>
              </td>
              <td>
                The email provider accepted it. Final. It doesn’t yet tell you that the email
                reached the inbox.
              </td>
            </tr>
            <tr>
              <td>
                <span className="badge badge-failed">failed</span>
              </td>
              <td>
                Neuron gave up: 5 attempts failed, or the provider refused the email for a reason
                that won’t change, such as an invalid address. Final.
              </td>
            </tr>
          </tbody>
        </table>
      </div>
      <p>
        Attempts are about 1, 2, 4 and 8 minutes apart, give or take 20%, so an email that keeps
        failing is marked <code>failed</code> about 15 minutes after it was sent.
      </p>

      <DocHeading id="events">Events</DocHeading>
      <FieldList
        fields={[
          {
            name: 'type',
            type: 'string',
            description: (
              <>
                <code>queued</code> (accepted), <code>attempt_failed</code> (an attempt failed and
                another will follow), <code>sent</code> or <code>failed</code>.
              </>
            ),
          },
          {
            name: 'attempt',
            type: 'number',
            description: 'Which attempt the event is about, from 1. 0 before any attempt.',
          },
          {
            name: 'error',
            type: 'string | null',
            description: (
              <>
                Why the attempt failed, for <code>attempt_failed</code> and <code>failed</code>.
              </>
            ),
          },
          { name: 'createdAt', type: 'string', description: 'When it happened.' },
        ]}
      />

      <DocHeading id="polling">Checking for delivery</DocHeading>
      <Callout>
        <p>
          Most emails are <code>sent</code> within a few seconds. If you check in a loop, wait a few
          seconds between checks and stop at <code>sent</code> or <code>failed</code>: every check
          counts towards your key’s limit of 60 requests a minute.
        </p>
      </Callout>

      <DocHeading id="errors">Errors</DocHeading>
      <div className="table-wrap">
        <table className="table">
          <thead>
            <tr>
              <th scope="col">Status</th>
              <th scope="col">Message</th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <td>400</td>
              <td>
                <code>Message ID must be a UUID</code>
              </td>
            </tr>
            <tr>
              <td>401</td>
              <td>The API key is missing, unknown or revoked.</td>
            </tr>
            <tr>
              <td>404</td>
              <td>
                <code>Message not found</code>
              </td>
            </tr>
            <tr>
              <td>429</td>
              <td>
                Your key’s <Link href="/docs/rate-limits">rate limit</Link> is used up.
              </td>
            </tr>
          </tbody>
        </table>
      </div>
    </article>
  );
}
