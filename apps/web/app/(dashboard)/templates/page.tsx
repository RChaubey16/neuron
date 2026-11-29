import { TEMPLATE_IDS, TEMPLATE_VARIABLES } from '@neuron/core';
import { TEMPLATES } from '@neuron/templates';
import type { Metadata } from 'next';
import Link from 'next/link';

export const metadata: Metadata = { title: 'Templates · Neuron' };

/** The built-in templates, each with its subject and variables. */
export default function TemplatesPage() {
  return (
    <section>
      <div className="page-heading">
        <h1>Templates</h1>
      </div>
      <p className="muted lead">
        Send <code>templateId</code> and <code>variables</code> to <code>POST /v1/emails</code>{' '}
        instead of HTML. Neuron checks the variables and builds the email.
      </p>
      <ul className="template-grid">
        {TEMPLATE_IDS.map((id) => {
          const variables = Object.entries(TEMPLATE_VARIABLES[id]);
          return (
            <li key={id}>
              <Link href={`/templates/${id}`} className="card template-card">
                <h2>{TEMPLATES[id].name}</h2>
                <code className="muted">{id}</code>
                <p className="muted">
                  Subject: {TEMPLATES[id].subject(TEMPLATES[id].example as never)}
                </p>
                <p className="variable-list">
                  {variables.map(([name, spec]) => (
                    <span key={name} className={spec.required ? 'variable required' : 'variable'}>
                      {name}
                    </span>
                  ))}
                </p>
              </Link>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
