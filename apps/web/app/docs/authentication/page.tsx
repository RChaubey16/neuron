import type { Metadata } from 'next';
import Link from 'next/link';
import { CodeTabs } from '@/components/docs/code-tabs';
import { Callout, CodeBlock, DocHeading, Endpoint, FieldList } from '@/components/docs/doc-blocks';
import { getConfig } from '@/lib/config';
import { codeSamples } from '@/lib/docs';
import { json } from '@/lib/docs-examples';

export const metadata: Metadata = { title: 'Authentication' };

/** How API keys work: creating, sending, checking, revoking and protecting them. */
export default function AuthenticationPage() {
  const { apiPublicUrl } = getConfig();

  return (
    <article className="prose">
      <p className="eyebrow">Getting started</p>
      <h1>Authentication</h1>
      <p className="lead">
        Every request to <code>/v1</code> is authenticated with an API key, sent as a bearer token.
      </p>

      <DocHeading id="sending-the-key">Sending the key</DocHeading>
      <p>
        Put the key in the <code>Authorization</code> header of every request:
      </p>
      <CodeBlock title="Header" code="Authorization: Bearer nrn_..." />
      <p>
        A request without the header, or with a key that’s unknown or revoked, gets{' '}
        <code>401 Unauthorized</code>.
      </p>

      <DocHeading id="managing-keys">Creating and revoking keys</DocHeading>
      <p>
        Keys are managed on the dashboard’s <Link href="/api-keys">API keys</Link> page. Signing in
        to the dashboard uses Google, and is open only to accounts on Neuron’s list of allowed
        accounts.
      </p>
      <ul>
        <li>
          <strong>Create:</strong> give the key a name of up to 64 characters that says where it’s
          used. The key is shown once; copy it then. You can have up to 25 active keys.
        </li>
        <li>
          <strong>Revoke:</strong> a revoked key stops working at once, and can’t be turned back on.
          Revoked keys stay listed, with the time each was revoked.
        </li>
        <li>
          <strong>Rotate:</strong> create the new key, deploy it, check that requests use it (its
          “last used” time changes), then revoke the old one. The “last used” time is updated at
          most once a minute.
        </li>
      </ul>
      <p>
        Use a separate key for each app or environment. All your keys send from the same account:
        they share its daily email quota, and any of them can read the emails sent with the others.
        Each key has its own per-minute limit (see <Link href="/docs/rate-limits">Rate limits</Link>
        ).
      </p>

      <DocHeading id="key-format">Key format</DocHeading>
      <p>
        A key is <code>nrn_</code> followed by 43 random characters (letters, digits, <code>-</code>{' '}
        and <code>_</code>), for example <code>nrn_Xk3pQ9vL…</code>. The fixed prefix lets secret
        scanners recognise a leaked key. The dashboard shows each key’s first 12 characters, so you
        can tell keys apart without seeing the whole key.
      </p>

      <DocHeading id="keeping-keys-safe">Keeping keys safe</DocHeading>
      <Callout tone="warning">
        <p>
          A key can send email in your name. Treat it like a password: keep it in an environment
          variable or a secrets manager, never in a browser or mobile app, and never in Git. If a
          key leaks, revoke it straight away.
        </p>
      </Callout>
      <p>
        An IP address that sends 20 invalid keys within a minute is refused for the rest of that
        minute, even with a valid key, so keys can’t be guessed.
      </p>

      <DocHeading id="check-a-key">Check a key</DocHeading>
      <Endpoint method="GET" path="/v1/me" />
      <p>
        Returns the key the request used and the account it belongs to. Use it to check your setup,
        for example in a health check or after rotating a key.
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
      <FieldList
        fields={[
          { name: 'apiKey.id', type: 'string', description: 'The key’s ID.' },
          { name: 'apiKey.name', type: 'string', description: 'The name you gave the key.' },
          {
            name: 'apiKey.prefix',
            type: 'string',
            description: 'The key’s first 12 characters, as shown in the dashboard.',
          },
          { name: 'user.id', type: 'string', description: 'Your account’s ID.' },
          { name: 'user.email', type: 'string', description: 'Your account’s email address.' },
        ]}
      />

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
              <td>401</td>
              <td>
                <code>
                  Missing API key. Send it as &quot;Authorization: Bearer &lt;key&gt;&quot;.
                </code>
              </td>
            </tr>
            <tr>
              <td>401</td>
              <td>
                <code>Invalid or revoked API key</code>
              </td>
            </tr>
            <tr>
              <td>429</td>
              <td>
                <code>Too many requests with an invalid API key from this IP address. …</code>
              </td>
            </tr>
          </tbody>
        </table>
      </div>
    </article>
  );
}
