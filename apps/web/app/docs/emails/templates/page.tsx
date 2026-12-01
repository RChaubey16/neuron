import { TEMPLATE_IDS, TEMPLATE_VARIABLES, type VariableSpec } from '@neuron/core';
import { TEMPLATES } from '@neuron/templates';
import type { Metadata } from 'next';
import Link from 'next/link';
import { CodeTabs } from '@/components/docs/code-tabs';
import { CodeBlock, DocHeading, FieldList } from '@/components/docs/doc-blocks';
import { getConfig } from '@/lib/config';
import { codeSamples } from '@/lib/docs';
import { json } from '@/lib/docs-examples';
import { describeVariable } from '@/lib/variables';

export const metadata: Metadata = { title: 'Templates' };

/** What each template is for, in a sentence. */
const PURPOSES: Record<(typeof TEMPLATE_IDS)[number], string> = {
  welcome: 'Greets a new user, with an optional button to get started.',
  'password-reset': 'Sends a link that resets a password, and says how long it works.',
  'verification-code': 'Sends a one-time code, for signing in or confirming an address.',
  notification: 'A heading, a few paragraphs and an optional button, for anything else.',
};

/**
 * The templates and their variables. Generated from the same descriptions
 * the API checks requests against, so it can't fall out of date.
 */
export default function TemplatesDocsPage() {
  const { apiPublicUrl } = getConfig();

  return (
    <article className="prose">
      <p className="eyebrow">Emails</p>
      <h1>Templates</h1>
      <p className="lead">
        Ready-made emails for the messages most apps send. Name a template and give its variables;
        Neuron writes the subject, the HTML and the plain-text version.
      </p>

      <DocHeading id="using-a-template">Using a template</DocHeading>
      <p>
        Send <code>templateId</code> and <code>variables</code> to{' '}
        <Link href="/docs/emails/send">POST /v1/emails</Link> instead of <code>subject</code> and{' '}
        <code>html</code>:
      </p>
      <ul>
        <li>
          Variables are checked against the template. A missing required variable, an unknown one,
          or a value of the wrong kind is refused with 400, and every problem is listed.
        </li>
        <li>
          Text is escaped, so it can’t add HTML to the email. URLs must start with{' '}
          <code>http://</code> or <code>https://</code>.
        </li>
        <li>
          Send <code>subject</code> as well to replace the template’s subject.
        </li>
      </ul>
      <p>
        Signed in, you can preview every template in the dashboard’s{' '}
        <Link href="/templates">Templates</Link> page.
      </p>

      {TEMPLATE_IDS.map((id) => {
        const entry = TEMPLATES[id];
        const specs = Object.entries(TEMPLATE_VARIABLES[id]) as [string, VariableSpec][];
        const subject = (entry.subject as (variables: unknown) => string)(entry.example);
        return (
          <section key={id}>
            <DocHeading id={id}>{entry.name}</DocHeading>
            <p>
              <code>{id}</code> · {PURPOSES[id]} With the example below, the subject is “{subject}
              ”.
            </p>
            <FieldList
              fields={specs.map(([name, spec]) => ({
                name,
                type: describeVariable(spec),
                required: spec.required,
                description: spec.description,
              }))}
            />
            <CodeTabs
              title="Example"
              samples={codeSamples({
                method: 'POST',
                baseUrl: apiPublicUrl,
                path: '/v1/emails',
                body: { to: 'ada@example.com', templateId: id, variables: entry.example },
              })}
            />
          </section>
        );
      })}

      <DocHeading id="validation-errors">Validation errors</DocHeading>
      <p>A request whose variables don’t match its template gets a 400 that lists every problem:</p>
      <CodeBlock
        title="Response · 400"
        code={json({
          message: [
            'variables.colour is not a variable of the verification-code template',
            'variables.code is required (The one-time code, 4 to 12 letters or digits)',
          ],
          error: 'Bad Request',
          statusCode: 400,
        })}
      />
    </article>
  );
}
