import { TEMPLATE_VARIABLES } from '@neuron/core';
import { describe, expect, it } from 'vitest';
import { codeSamples, DOCS_NAV, docsNeighbours, shellQuote, toJavaScript, toPython } from './docs';
import { describeVariable } from './variables';

describe('DOCS_NAV', () => {
  it('lists every page once, under /docs', () => {
    const hrefs = DOCS_NAV.flatMap((group) => group.pages.map((page) => page.href));

    expect(new Set(hrefs).size).toBe(hrefs.length);
    for (const href of hrefs) expect(href === '/docs' || href.startsWith('/docs/')).toBe(true);
  });
});

describe('docsNeighbours', () => {
  it('links the first page only forwards', () => {
    expect(docsNeighbours('/docs')).toEqual({
      previous: undefined,
      next: { href: '/docs/quickstart', title: 'Quickstart' },
    });
  });

  it('links across groups', () => {
    const { previous, next } = docsNeighbours('/docs/authentication');

    expect(previous?.href).toBe('/docs/quickstart');
    expect(next?.href).toBe('/docs/emails/send');
  });

  it('links the last page only backwards', () => {
    expect(docsNeighbours('/docs/errors').next).toBeUndefined();
  });

  it('has no neighbours for a path outside the docs', () => {
    expect(docsNeighbours('/messages')).toEqual({});
  });
});

describe('toJavaScript', () => {
  it('leaves identifier keys unquoted and single-quotes strings', () => {
    expect(toJavaScript({ to: 'a@b.co', 'Idempotency-Key': 'k', n: 5 })).toBe(
      "{\n  to: 'a@b.co',\n  'Idempotency-Key': 'k',\n  n: 5,\n}",
    );
  });

  it('escapes quotes, backslashes and line breaks', () => {
    expect(toJavaScript(`it's "a"\\b\nc`)).toBe(`'it\\'s "a"\\\\b\\nc'`);
  });

  it('indents nested values and writes empty ones inline', () => {
    expect(toJavaScript({ a: { b: [1] }, c: {}, d: [] })).toBe(
      '{\n  a: {\n    b: [\n      1,\n    ],\n  },\n  c: {},\n  d: [],\n}',
    );
  });

  it('evaluates back to the same value', () => {
    const value = { to: "o'neil@example.com", variables: { body: 'One\n\nTwo "quoted"' } };

    expect(new Function(`return ${toJavaScript(value)}`)()).toEqual(value);
  });
});

describe('toPython', () => {
  it('uses Python constants and double-quoted strings', () => {
    expect(toPython({ yes: true, no: false, none: null, n: 1.5, s: 'x' })).toBe(
      '{\n    "yes": True,\n    "no": False,\n    "none": None,\n    "n": 1.5,\n    "s": "x",\n}',
    );
  });
});

describe('shellQuote', () => {
  it('wraps text in single quotes and escapes the single quotes in it', () => {
    expect(shellQuote(`it's`)).toBe(`'it'\\''s'`);
  });
});

describe('codeSamples', () => {
  const post = codeSamples({
    method: 'POST',
    baseUrl: 'https://api.example.com',
    path: '/v1/emails',
    headers: { 'Idempotency-Key': 'order-1' },
    body: { to: 'ada@example.com', subject: 'Hi' },
  });

  it('gives cURL, Node.js and Python, in that order', () => {
    expect(post.map((sample) => sample.label)).toEqual(['cURL', 'Node.js', 'Python']);
  });

  it('reads the key from NEURON_API_KEY in every language', () => {
    const [curl, node, python] = post.map((sample) => sample.code);

    expect(curl).toContain('-H "Authorization: Bearer $NEURON_API_KEY"');
    expect(node).toContain('Authorization: `Bearer ${process.env.NEURON_API_KEY}`');
    expect(python).toContain(`f"Bearer {os.environ['NEURON_API_KEY']}"`);
  });

  it('sends the method, extra headers and JSON body', () => {
    const [curl, node, python] = post.map((sample) => sample.code);

    expect(curl).toContain('curl -X POST https://api.example.com/v1/emails');
    expect(curl).toContain(`-H 'Idempotency-Key: order-1'`);
    expect(curl).toContain('-H "Content-Type: application/json"');
    expect(curl).toContain(`-d '{\n  "to": "ada@example.com",\n  "subject": "Hi"\n}'`);
    expect(node).toContain("method: 'POST',");
    expect(node).toContain("'Idempotency-Key': 'order-1',");
    expect(node).toContain("body: JSON.stringify({\n    to: 'ada@example.com',");
    expect(python).toContain('response = requests.post(');
    expect(python).toContain('"Idempotency-Key": "order-1",');
    expect(python).toContain('json={\n        "to": "ada@example.com",');
  });

  it('leaves out the method, body and Content-Type for GET', () => {
    const [curl, node, python] = codeSamples({
      method: 'GET',
      baseUrl: 'https://api.example.com',
      path: '/v1/me',
    }).map((sample) => sample.code);

    expect(curl).toBe(
      'curl https://api.example.com/v1/me \\\n  -H "Authorization: Bearer $NEURON_API_KEY"',
    );
    expect(node).not.toContain('method');
    expect(node).not.toContain('Content-Type');
    expect(python).toContain('requests.get(');
    expect(python).not.toContain('json=');
  });
});

describe('describeVariable', () => {
  it('describes each kind, with its length limit', () => {
    const welcome = TEMPLATE_VARIABLES.welcome;
    const code = TEMPLATE_VARIABLES['verification-code'];

    expect(describeVariable(welcome.name)).toBe('Text, up to 100 characters');
    expect(describeVariable(welcome.actionUrl)).toBe('http or https URL');
    expect(describeVariable(code.code)).toBe('4–12 letters or digits');
    expect(describeVariable(code.expiresInMinutes)).toBe('Whole minutes, 1 to 10,080');
  });
});
