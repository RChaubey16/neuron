import type { ApiKeyView } from '@neuron/core';
import type { Metadata } from 'next';
import { api } from '@/lib/api';
import { DISPLAY_TIME_ZONE_LABEL, formatDateTime, formatShortDateTime } from '@/lib/format';
import { CreateKeyForm } from './create-key-form';
import { RevokeButton } from './revoke-button';

export const metadata: Metadata = { title: 'API keys · Neuron' };

/** The user's API keys: create one, see when each was last used, and revoke them. */
export default async function ApiKeysPage() {
  const keys = await api<ApiKeyView[]>('/api-keys');
  const active = keys.filter((key) => !key.revokedAt);
  const revoked = keys.filter((key) => key.revokedAt);

  return (
    <section>
      <div className="page-heading">
        <h1>API keys</h1>
      </div>
      <p className="muted lead">
        Send a key as <code>Authorization: Bearer &lt;key&gt;</code> to call <code>/v1</code>. Only
        a hash of each key is stored, so a lost key can’t be recovered: revoke it and create
        another.
      </p>

      <CreateKeyForm activeKeyIds={active.map((key) => key.id)} />

      <div className="card table-card">
        {active.length === 0 ? (
          <p className="empty muted">No active keys.</p>
        ) : (
          <table className="table">
            <thead>
              <tr>
                <th scope="col">Name</th>
                <th scope="col">Key</th>
                <th scope="col">Created ({DISPLAY_TIME_ZONE_LABEL})</th>
                <th scope="col">Last used ({DISPLAY_TIME_ZONE_LABEL})</th>
                <th scope="col">
                  <span className="visually-hidden">Actions</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {active.map((key) => (
                <tr key={key.id}>
                  <td className="cell-strong">{key.name}</td>
                  <td>
                    <code>{key.prefix}…</code>
                  </td>
                  <td className="muted nowrap">{formatShortDateTime(key.createdAt)}</td>
                  <td className="muted nowrap">
                    {key.lastUsedAt ? formatShortDateTime(key.lastUsedAt) : 'Never'}
                  </td>
                  <td className="actions">
                    <RevokeButton id={key.id} name={key.name} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>

      {revoked.length > 0 ? (
        <details className="card revoked">
          <summary>Revoked keys ({revoked.length})</summary>
          <ul className="plain-list">
            {revoked.map((key) => (
              <li key={key.id}>
                <span className="cell-strong">{key.name}</span>{' '}
                <code className="muted">{key.prefix}…</code>{' '}
                <span className="muted">revoked {formatDateTime(key.revokedAt)}</span>
              </li>
            ))}
          </ul>
        </details>
      ) : null}
    </section>
  );
}
