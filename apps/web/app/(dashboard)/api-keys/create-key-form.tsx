'use client';

import { useActionState, useState } from 'react';
import { createApiKey, type CreateKeyState } from '@/app/actions';

/**
 * The form that creates an API key. After a key is created it shows the full
 * key once, with a copy button: it can't be shown again. The key stops being
 * shown when it's dismissed, or once it's no longer active (revoked in the list
 * below), so a revoked key is never offered for copying.
 *
 * @param params - IDs of the user's active keys, from the page ({ activeKeyIds: string[] }).
 * @returns JSX.Element - The form, and the new key when there is one.
 */
export function CreateKeyForm({ activeKeyIds }: { activeKeyIds: string[] }) {
  const [state, action, pending] = useActionState<CreateKeyState, FormData>(createApiKey, {
    status: 'idle',
  });
  const [copied, setCopied] = useState<string | null>(null);
  const [dismissed, setDismissed] = useState<string | null>(null);
  const created =
    state.status === 'created' && state.key.id !== dismissed && activeKeyIds.includes(state.key.id)
      ? state.key
      : null;

  return (
    <div className="card">
      <h2>Create a key</h2>
      <form action={action} className="inline-form">
        <label htmlFor="key-name" className="visually-hidden">
          Key name
        </label>
        <input
          id="key-name"
          name="name"
          className="input"
          placeholder="Name, e.g. production"
          maxLength={64}
          required
          disabled={pending}
        />
        <button type="submit" className="button button-primary" disabled={pending}>
          {pending ? 'Creating…' : 'Create key'}
        </button>
      </form>

      {state.status === 'error' ? (
        <p className="notice notice-error" role="alert">
          {state.message}
        </p>
      ) : null}

      {created ? (
        <div className="new-key" role="status">
          <p>
            <strong>{created.name}</strong> is ready. Copy the key now: it won’t be shown again.
          </p>
          <div className="key-row">
            <code className="key-value">{created.key}</code>
            <button
              type="button"
              className="button"
              onClick={() => {
                void navigator.clipboard.writeText(created.key).then(() => setCopied(created.id));
              }}
            >
              {copied === created.id ? 'Copied' : 'Copy'}
            </button>
            <button
              type="button"
              className="button button-quiet"
              onClick={() => setDismissed(created.id)}
            >
              Done
            </button>
          </div>
        </div>
      ) : null}
    </div>
  );
}
