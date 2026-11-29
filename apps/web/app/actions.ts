'use server';

import { type CreatedApiKey, SESSION_COOKIE } from '@neuron/core';
import { refresh } from 'next/cache';
import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import { ApiError, api } from '@/lib/api';
import { getConfig } from '@/lib/config';

/** What the create-key form shows after a submit. */
export type CreateKeyState =
  | { status: 'idle' }
  | { status: 'created'; key: CreatedApiKey }
  | { status: 'error'; message: string };

/**
 * Creates an API key from the dashboard's form. The full key comes back only
 * here, so the form shows it once.
 *
 * @param _previous - The form's previous state, unused (CreateKeyState).
 * @param form - The submitted form, with `name` (FormData).
 * @returns Promise<CreateKeyState> - The new key, or why it couldn't be created.
 */
export async function createApiKey(
  _previous: CreateKeyState,
  form: FormData,
): Promise<CreateKeyState> {
  const name = String(form.get('name') ?? '').trim();
  if (name.length === 0) return { status: 'error', message: 'Give the key a name.' };

  try {
    const key = await api<CreatedApiKey>('/api-keys', { method: 'POST', body: { name } });
    refresh();
    return { status: 'created', key };
  } catch (error) {
    if (error instanceof ApiError) return { status: 'error', message: error.message };
    throw error;
  }
}

/**
 * Revokes one of the user's API keys, then refreshes the list.
 *
 * @param form - The submitted form, with the key's `id` (FormData).
 * @returns Promise<void> - Resolves once the key is revoked.
 * @throws ApiError - When the API refuses, e.g. the key isn't the user's.
 */
export async function revokeApiKey(form: FormData): Promise<void> {
  const id = String(form.get('id') ?? '');
  await api<void>(`/api-keys/${encodeURIComponent(id)}`, { method: 'DELETE' });
  refresh();
}

/**
 * Signs out by clearing the session cookie, with the domain it was set on.
 * Sessions are signed tokens with no server-side state, so there's nothing
 * else to end.
 *
 * @returns Promise<never> - Redirects to the sign-in page.
 */
export async function signOut(): Promise<never> {
  const { cookieDomain } = getConfig();
  (await cookies()).delete({ name: SESSION_COOKIE, path: '/', domain: cookieDomain });
  redirect('/sign-in');
}
