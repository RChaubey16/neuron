'use client';

import { useState } from 'react';
import { useFormStatus } from 'react-dom';
import { revokeApiKey } from '@/app/actions';

/**
 * The confirm step's submit button, disabled while the key is being revoked.
 *
 * @param params - The key's name, for screen readers ({ name: string }).
 * @returns JSX.Element - The button.
 */
function ConfirmButton({ name }: { name: string }) {
  const { pending } = useFormStatus();
  return (
    <button
      type="submit"
      className="button button-danger"
      disabled={pending}
      aria-label={`Revoke ${name} for good`}
    >
      {pending ? 'Revoking…' : 'Revoke for good'}
    </button>
  );
}

/**
 * Revokes a key in two steps, since it can't be undone: "Revoke" first asks
 * for confirmation in place, without a browser dialog.
 *
 * @param params - The key's ID and name ({ id: string; name: string }).
 * @returns JSX.Element - The button, or the confirm and cancel buttons.
 */
export function RevokeButton({ id, name }: { id: string; name: string }) {
  const [confirming, setConfirming] = useState(false);

  if (!confirming) {
    return (
      <button
        type="button"
        className="button button-quiet"
        onClick={() => setConfirming(true)}
        aria-label={`Revoke ${name}`}
      >
        Revoke
      </button>
    );
  }

  return (
    <form action={revokeApiKey} className="confirm-row">
      <input type="hidden" name="id" value={id} />
      <ConfirmButton name={name} />
      <button type="button" className="button button-quiet" onClick={() => setConfirming(false)}>
        Cancel
      </button>
    </form>
  );
}
