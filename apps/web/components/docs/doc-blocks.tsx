import type { ReactNode } from 'react';
import { CopyButton } from './copy-button';

/**
 * A section heading with an anchor link, so a section can be linked to
 * directly (`/docs/errors#status-codes`).
 *
 * @param params - The anchor's ID and the heading's text ({ id: string; children: ReactNode }).
 * @returns JSX.Element - The heading.
 */
export function DocHeading({ id, children }: { id: string; children: ReactNode }) {
  return (
    <h2 id={id}>
      {children}
      <a className="heading-anchor" href={`#${id}`} aria-label="Link to this section">
        #
      </a>
    </h2>
  );
}

/**
 * The method and path of an endpoint, at the top of its page.
 *
 * @param params - The HTTP method and the path ({ method: 'GET' | 'POST'; path: string }).
 * @returns JSX.Element - The endpoint line.
 */
export function Endpoint({ method, path }: { method: 'GET' | 'POST'; path: string }) {
  return (
    <p className="endpoint">
      <span className={`method method-${method.toLowerCase()}`}>{method}</span>
      <code className="endpoint-path">{path}</code>
    </p>
  );
}

/**
 * A block of code or JSON with a title and a copy button, e.g. a response.
 *
 * @param params - The title above it and the code ({ title: string; code: string }).
 * @returns JSX.Element - The block.
 */
export function CodeBlock({ title, code }: { title: string; code: string }) {
  return (
    <div className="code-panel">
      <div className="code-panel-header">
        <span className="code-panel-title">{title}</span>
        <CopyButton text={code} />
      </div>
      <pre tabIndex={0}>
        <code>{code}</code>
      </pre>
    </div>
  );
}

/** One field of a request or response. */
export interface Field {
  name: string;
  /** e.g. `string` or `string | null`. */
  type: string;
  required?: boolean;
  description: ReactNode;
}

/**
 * A list of fields with their types and descriptions. A list rather than a
 * table, so long descriptions stay readable at phone width.
 *
 * @param params - The fields ({ fields: Field[] }).
 * @returns JSX.Element - The list.
 */
export function FieldList({ fields }: { fields: Field[] }) {
  return (
    <dl className="fields">
      {fields.map((field) => (
        <div key={field.name} className="field">
          <dt>
            <code className="field-name">{field.name}</code>
            <span className="field-type">{field.type}</span>
            {field.required ? <span className="field-required">required</span> : null}
          </dt>
          <dd>{field.description}</dd>
        </div>
      ))}
    </dl>
  );
}

/**
 * A highlighted note: something to know before going further.
 *
 * @param params - The note, and whether it's a warning
 *   ({ children: ReactNode; tone?: 'note' | 'warning' }, tone defaults to `note`).
 * @returns JSX.Element - The note.
 */
export function Callout({
  children,
  tone = 'note',
}: {
  children: ReactNode;
  tone?: 'note' | 'warning';
}) {
  return <div className={`callout callout-${tone}`}>{children}</div>;
}
