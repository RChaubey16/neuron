/** One page of the API docs, as listed in the docs sidebar. */
export interface DocsPage {
  href: string;
  title: string;
}

/** A titled group of pages in the docs sidebar. */
export interface DocsGroup {
  title: string;
  pages: DocsPage[];
}

/**
 * The docs' table of contents, in reading order. The sidebar and the
 * previous/next links at the bottom of each page both come from it. Endpoints
 * are grouped by channel (`/docs/emails/…`), so SMS can get its own group later.
 */
export const DOCS_NAV: DocsGroup[] = [
  {
    title: 'Getting started',
    pages: [
      { href: '/docs', title: 'Introduction' },
      { href: '/docs/quickstart', title: 'Quickstart' },
      { href: '/docs/authentication', title: 'Authentication' },
    ],
  },
  {
    title: 'Emails',
    pages: [
      { href: '/docs/emails/send', title: 'Send an email' },
      { href: '/docs/emails/retrieve', title: 'Retrieve an email' },
      { href: '/docs/emails/templates', title: 'Templates' },
    ],
  },
  {
    title: 'Reference',
    pages: [
      { href: '/docs/idempotency', title: 'Idempotency' },
      { href: '/docs/rate-limits', title: 'Rate limits' },
      { href: '/docs/errors', title: 'Errors' },
    ],
  },
];

/** Every docs page in reading order. */
const DOCS_PAGES = DOCS_NAV.flatMap((group) => group.pages);

/**
 * Finds the pages before and after the current one, for the links at the
 * bottom of a docs page.
 *
 * @param pathname - The current page's path, e.g. `/docs/quickstart` (string).
 * @returns { previous?: DocsPage; next?: DocsPage } - The neighbouring pages;
 *   both are missing for a path that isn't in the docs.
 */
export function docsNeighbours(pathname: string): { previous?: DocsPage; next?: DocsPage } {
  const index = DOCS_PAGES.findIndex((page) => page.href === pathname);
  if (index === -1) return {};
  return { previous: DOCS_PAGES[index - 1], next: DOCS_PAGES[index + 1] };
}

/** An API call shown in the docs, from which every language's sample is built. */
export interface ApiCall {
  method: 'GET' | 'POST';
  /** The API's address, e.g. `https://api.neuron.example.com`. */
  baseUrl: string;
  /** The path, e.g. `/v1/emails`. */
  path: string;
  /** Headers besides Authorization and Content-Type. */
  headers?: Record<string, string>;
  /** The JSON body, for POST. */
  body?: unknown;
}

/** One language's version of an API call. */
export interface CodeSample {
  /** Shown on the tab, e.g. `Node.js`. */
  label: string;
  code: string;
}

/** The environment variable every sample reads the API key from. */
export const API_KEY_ENV = 'NEURON_API_KEY';

const IDENTIFIER = /^[A-Za-z_$][\w$]*$/;

/**
 * Indents every line after the first, so a multi-line value can sit inside
 * already-indented code.
 *
 * @param text - The text to indent (string).
 * @param spaces - How many spaces to add (number).
 * @returns string - The text with its later lines indented.
 */
function indentRest(text: string, spaces: number): string {
  return text.replaceAll('\n', `\n${' '.repeat(spaces)}`);
}

/**
 * Writes a JSON value as a JavaScript literal, the way a person would type
 * it: keys unquoted where they can be, strings in single quotes.
 *
 * @param value - A JSON-compatible value (unknown).
 * @param depth - How deeply nested the value is, for indentation (number, defaults to 0).
 * @returns string - The literal, indented by two spaces per level.
 */
export function toJavaScript(value: unknown, depth = 0): string {
  const pad = '  '.repeat(depth + 1);
  const end = '  '.repeat(depth);
  if (typeof value === 'string') {
    // JSON's escapes are valid in JavaScript; swap the quote style.
    return `'${JSON.stringify(value).slice(1, -1).replaceAll('\\"', '"').replaceAll("'", "\\'")}'`;
  }
  if (Array.isArray(value)) {
    if (value.length === 0) return '[]';
    return `[\n${value.map((item) => `${pad}${toJavaScript(item, depth + 1)},`).join('\n')}\n${end}]`;
  }
  if (typeof value === 'object' && value !== null) {
    const entries = Object.entries(value);
    if (entries.length === 0) return '{}';
    const lines = entries.map(([key, item]) => {
      const name = IDENTIFIER.test(key) ? key : toJavaScript(key);
      return `${pad}${name}: ${toJavaScript(item, depth + 1)},`;
    });
    return `{\n${lines.join('\n')}\n${end}}`;
  }
  return JSON.stringify(value) ?? 'undefined';
}

/**
 * Writes a JSON value as a Python literal: like JSON, but with `True`,
 * `False` and `None`.
 *
 * @param value - A JSON-compatible value (unknown).
 * @param depth - How deeply nested the value is, for indentation (number, defaults to 0).
 * @returns string - The literal, indented by four spaces per level.
 */
export function toPython(value: unknown, depth = 0): string {
  const pad = '    '.repeat(depth + 1);
  const end = '    '.repeat(depth);
  if (value === null || value === undefined) return 'None';
  if (value === true) return 'True';
  if (value === false) return 'False';
  if (Array.isArray(value)) {
    if (value.length === 0) return '[]';
    return `[\n${value.map((item) => `${pad}${toPython(item, depth + 1)},`).join('\n')}\n${end}]`;
  }
  if (typeof value === 'object') {
    const entries = Object.entries(value);
    if (entries.length === 0) return '{}';
    const lines = entries.map(
      ([key, item]) => `${pad}${JSON.stringify(key)}: ${toPython(item, depth + 1)},`,
    );
    return `{\n${lines.join('\n')}\n${end}}`;
  }
  return JSON.stringify(value);
}

/**
 * Quotes text for a POSIX shell, in single quotes, so nothing in it is expanded.
 *
 * @param text - The text to quote (string).
 * @returns string - The quoted text.
 */
export function shellQuote(text: string): string {
  return `'${text.replaceAll("'", `'\\''`)}'`;
}

/**
 * Builds the cURL, Node.js and Python versions of an API call. Every sample
 * reads the key from the NEURON_API_KEY environment variable, so nobody pastes
 * a real key into code.
 *
 * @param call - The method, address, extra headers and body (ApiCall).
 * @returns CodeSample[] - The samples, cURL first.
 */
export function codeSamples(call: ApiCall): CodeSample[] {
  const url = `${call.baseUrl}${call.path}`;
  const hasBody = call.body !== undefined;
  const extra = Object.entries(call.headers ?? {});

  const curlLines = [
    call.method === 'GET' ? `curl ${url}` : `curl -X ${call.method} ${url}`,
    `-H "Authorization: Bearer $${API_KEY_ENV}"`,
    ...(hasBody ? ['-H "Content-Type: application/json"'] : []),
    ...extra.map(([name, value]) => `-H ${shellQuote(`${name}: ${value}`)}`),
    ...(hasBody ? [`-d ${shellQuote(JSON.stringify(call.body, null, 2))}`] : []),
  ];

  const nodeHeaders = [
    `Authorization: \`Bearer \${process.env.${API_KEY_ENV}}\`,`,
    ...(hasBody ? ["'Content-Type': 'application/json',"] : []),
    ...extra.map(([name, value]) => `${toJavaScript(name)}: ${toJavaScript(value)},`),
  ];
  const nodeOptions = [
    ...(call.method === 'GET' ? [] : [`method: '${call.method}',`]),
    `headers: {\n    ${nodeHeaders.join('\n    ')}\n  },`,
    ...(hasBody ? [`body: JSON.stringify(${indentRest(toJavaScript(call.body), 2)}),`] : []),
  ];
  const node = [
    `const response = await fetch('${url}', {`,
    `  ${nodeOptions.join('\n  ')}`,
    '});',
    'const data = await response.json();',
  ].join('\n');

  const pythonHeaders = [
    `"Authorization": f"Bearer {os.environ['${API_KEY_ENV}']}",`,
    ...extra.map(([name, value]) => `${JSON.stringify(name)}: ${JSON.stringify(value)},`),
  ];
  const pythonArgs = [
    `"${url}",`,
    `headers={\n        ${pythonHeaders.join('\n        ')}\n    },`,
    ...(hasBody ? [`json=${indentRest(toPython(call.body), 4)},`] : []),
    'timeout=10,',
  ];
  const python = [
    'import os',
    '',
    'import requests',
    '',
    `response = requests.${call.method.toLowerCase()}(`,
    `    ${pythonArgs.join('\n    ')}`,
    ')',
    'data = response.json()',
  ].join('\n');

  return [
    { label: 'cURL', code: curlLines.join(' \\\n  ') },
    { label: 'Node.js', code: node },
    { label: 'Python', code: python },
  ];
}
