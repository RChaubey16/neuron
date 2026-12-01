import type { Metadata } from 'next';
import Link from 'next/link';
import { CodeTabs } from '@/components/docs/code-tabs';
import { Callout, CodeBlock, DocHeading, Endpoint, FieldList } from '@/components/docs/doc-blocks';
import { getConfig } from '@/lib/config';
import { codeSamples } from '@/lib/docs';
import { EXAMPLE_EMAIL_ID, json } from '@/lib/docs-examples';

export const metadata: Metadata = { title: 'Send an email' };

/** `POST /v1/emails`: the request, the response, and what can go wrong. */
export default function SendEmailPage() {
  const { apiPublicUrl } = getConfig();

  return (
    <article className="prose">
      <p className="eyebrow">Emails</p>
      <h1>Send an email</h1>
      <Endpoint method="POST" path="/v1/emails" />
      <p className="lead">
        Queues an email to one recipient. Send your own HTML, or name a{' '}
        <Link href="/docs/emails/templates">template</Link> and give its variables.
      </p>

      <DocHeading id="with-html">Send your own HTML</DocHeading>
      <CodeTabs
        samples={codeSamples({
          method: 'POST',
          baseUrl: apiPublicUrl,
          path: '/v1/emails',
          headers: { 'Idempotency-Key': 'order-1042-confirmation' },
          body: {
            to: 'ada@example.com',
            subject: 'Your order has shipped',
            html: '<h1>On its way</h1><p>Order #1042 left our warehouse today.</p>',
            text: 'On its way\n\nOrder #1042 left our warehouse today.',
          },
        })}
      />

      <DocHeading id="with-a-template">Send a template</DocHeading>
      <p>
        Templates build the subject, HTML and plain text for you from a few variables. See{' '}
        <Link href="/docs/emails/templates">Templates</Link> for each template’s variables.
      </p>
      <CodeTabs
        samples={codeSamples({
          method: 'POST',
          baseUrl: apiPublicUrl,
          path: '/v1/emails',
          body: {
            to: 'ada@example.com',
            templateId: 'verification-code',
            variables: { productName: 'Acme', code: '482913', expiresInMinutes: 10 },
          },
        })}
      />

      <DocHeading id="headers">Headers</DocHeading>
      <FieldList
        fields={[
          {
            name: 'Authorization',
            type: 'string',
            required: true,
            description: (
              <>
                <code>Bearer</code> and your API key. See{' '}
                <Link href="/docs/authentication">Authentication</Link>.
              </>
            ),
          },
          {
            name: 'Content-Type',
            type: 'string',
            required: true,
            description: <code>application/json</code>,
          },
          {
            name: 'Idempotency-Key',
            type: 'string',
            description: (
              <>
                A unique value for this email, up to 255 printable ASCII characters without spaces.
                Repeating the request with the same key within 24 hours returns the first response
                instead of sending again. Recommended; see{' '}
                <Link href="/docs/idempotency">Idempotency</Link>.
              </>
            ),
          },
        ]}
      />

      <DocHeading id="body">Body</DocHeading>
      <p>
        Send either <code>subject</code> and <code>html</code>, or <code>templateId</code> and{' '}
        <code>variables</code>. Fields that aren’t listed here are refused with 400.
      </p>
      <FieldList
        fields={[
          {
            name: 'to',
            type: 'string',
            required: true,
            description:
              'The recipient’s email address, up to 320 characters. One recipient per request: send one request per person.',
          },
          {
            name: 'subject',
            type: 'string',
            description: (
              <>
                Required with <code>html</code>. 1 to 998 characters, with no line breaks. With a
                template, it replaces the template’s own subject.
              </>
            ),
          },
          {
            name: 'html',
            type: 'string',
            description: (
              <>
                The email’s HTML, up to 512 KiB. Required unless you use <code>templateId</code>.
              </>
            ),
          },
          {
            name: 'text',
            type: 'string',
            description: (
              <>
                A plain-text version for email clients that don’t show HTML, up to 256 KiB.
                Optional, and not allowed with <code>templateId</code>: templates write their own.
              </>
            ),
          },
          {
            name: 'templateId',
            type: 'string',
            description: (
              <>
                The template to build the email from: <code>welcome</code>,{' '}
                <code>password-reset</code>, <code>verification-code</code> or{' '}
                <code>notification</code>.
              </>
            ),
          },
          {
            name: 'variables',
            type: 'object',
            description: (
              <>
                The template’s variables. Required with <code>templateId</code>, and only allowed
                with it. Each template’s variables are listed in{' '}
                <Link href="/docs/emails/templates">Templates</Link>.
              </>
            ),
          },
        ]}
      />
      <p>The whole request body can be up to 1 MB.</p>
      <Callout>
        <p>
          Emails are sent from Neuron’s sender address, so there’s no <code>from</code> field. The
          address used is shown in each email’s <code>from</code> when you{' '}
          <Link href="/docs/emails/retrieve">retrieve it</Link>.
        </p>
      </Callout>

      <DocHeading id="response">Response</DocHeading>
      <p>
        <code>202 Accepted</code>: the email is stored and queued. It hasn’t been sent yet; it
        usually is within seconds. Use the <code>id</code> to{' '}
        <Link href="/docs/emails/retrieve">follow it</Link>.
      </p>
      <CodeBlock title="Response · 202" code={json({ id: EXAMPLE_EMAIL_ID, status: 'queued' })} />
      <FieldList
        fields={[
          { name: 'id', type: 'string', description: 'The email’s ID, a UUID.' },
          {
            name: 'status',
            type: 'string',
            description: (
              <>
                Always <code>queued</code> here.
              </>
            ),
          },
        ]}
      />
      <p>
        The response also carries the <Link href="/docs/rate-limits">rate limit headers</Link>, and{' '}
        <code>Idempotent-Replayed: true</code> when it repeats an earlier response.
      </p>

      <DocHeading id="after-the-response">After the response</DocHeading>
      <p>
        Neuron sends the email in the background. If the email provider fails, it tries again after
        about 1, 2, 4 and 8 minutes: up to 5 attempts in all. An error that won’t go away by
        retrying, such as an address the provider refuses, fails the email at once. See{' '}
        <Link href="/docs/emails/retrieve#statuses">statuses</Link>.
      </p>

      <DocHeading id="errors">Errors</DocHeading>
      <div className="table-wrap">
        <table className="table">
          <thead>
            <tr>
              <th scope="col">Status</th>
              <th scope="col">When</th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <td>400</td>
              <td>
                The body is invalid: a bad address, a missing field, an unknown field, or template
                variables that don’t match the template. <code>message</code> lists every problem.
              </td>
            </tr>
            <tr>
              <td>401</td>
              <td>The API key is missing, unknown or revoked.</td>
            </tr>
            <tr>
              <td>409</td>
              <td>
                Another request with the same <code>Idempotency-Key</code> is still being handled.
                Try again in a moment.
              </td>
            </tr>
            <tr>
              <td>413</td>
              <td>The body is larger than 1 MB.</td>
            </tr>
            <tr>
              <td>422</td>
              <td>
                The <code>Idempotency-Key</code> was already used with a different body.
              </td>
            </tr>
            <tr>
              <td>429</td>
              <td>
                A <Link href="/docs/rate-limits">rate limit</Link> or the daily quota is used up.
                Wait for <code>Retry-After</code> seconds.
              </td>
            </tr>
            <tr>
              <td>503</td>
              <td>
                The email couldn’t be queued, so it won’t be sent. Try again shortly; the same{' '}
                <code>Idempotency-Key</code> can be reused.
              </td>
            </tr>
          </tbody>
        </table>
      </div>
      <p>
        Requests refused with 400, 422 or 503 don’t count towards the daily quota. See{' '}
        <Link href="/docs/errors">Errors</Link> for the error body.
      </p>
    </article>
  );
}
