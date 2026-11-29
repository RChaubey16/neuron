import { isTemplateId, TEMPLATE_VARIABLES, type VariableSpec } from '@neuron/core';
import { renderTemplate, TEMPLATES } from '@neuron/templates';
import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { EmailPreview } from '@/components/email-preview';
import { getConfig } from '@/lib/config';

export const metadata: Metadata = { title: 'Template · Neuron' };

/** What each kind of variable accepts, for the variables table. */
const KIND_RULES: Record<VariableSpec['kind'], string> = {
  text: 'Text',
  url: 'http or https URL',
  code: '4–12 letters or digits',
  minutes: 'Whole minutes, 1 to 10,080',
};

/**
 * Describes what a variable accepts, including its length limit.
 *
 * @param spec - The variable's spec (VariableSpec).
 * @returns string - e.g. `Text, up to 100 characters`.
 */
function describeKind(spec: VariableSpec): string {
  const rule = KIND_RULES[spec.kind];
  return spec.maxLength ? `${rule}, up to ${spec.maxLength.toLocaleString('en')} characters` : rule;
}

/** One template: a preview with example variables, its variables, and an example request. */
export default async function TemplatePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!isTemplateId(id)) notFound();

  const entry = TEMPLATES[id];
  const email = await renderTemplate(id, entry.example as never);
  const variables = Object.entries(TEMPLATE_VARIABLES[id]) as [string, VariableSpec][];
  const { apiPublicUrl } = getConfig();
  const request = JSON.stringify(
    { to: 'someone@example.com', templateId: id, variables: entry.example },
    null,
    2,
  );

  return (
    <section>
      <p className="breadcrumb">
        <Link href="/templates">Templates</Link>
      </p>
      <div className="page-heading">
        <h1>{entry.name}</h1>
        <code className="muted">{id}</code>
      </div>

      <div className="detail-grid">
        <div className="card">
          <h2>Variables</h2>
          <table className="table compact">
            <thead>
              <tr>
                <th scope="col">Name</th>
                <th scope="col">Accepts</th>
                <th scope="col">Used for</th>
              </tr>
            </thead>
            <tbody>
              {variables.map(([name, spec]) => (
                <tr key={name}>
                  <td>
                    <code>{name}</code>
                    {spec.required ? <span className="required-mark"> required</span> : null}
                  </td>
                  <td className="muted">{describeKind(spec)}</td>
                  <td className="muted">{spec.description}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <div className="card">
          <h2>Example request</h2>
          <pre className="code-block">
            {`curl -X POST ${apiPublicUrl}/v1/emails \\
  -H "Authorization: Bearer nrn_..." \\
  -H "Content-Type: application/json" \\
  -d '${request}'`}
          </pre>
        </div>
      </div>

      <div className="card">
        <h2>Preview</h2>
        <p className="muted">
          Subject: <strong>{email.subject}</strong>, with the example variables above.
        </p>
        <EmailPreview html={email.html} title={`Preview of the ${entry.name} template`} />
      </div>
    </section>
  );
}
