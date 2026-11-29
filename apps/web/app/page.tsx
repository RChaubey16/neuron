import { SESSION_COOKIE } from '@neuron/core';
import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';

/**
 * Sends the browser to the message log when it has a session, and to sign-in
 * otherwise. It doesn't call the API, so Docker's health check can use it.
 */
export default async function HomePage() {
  const signedIn = (await cookies()).has(SESSION_COOKIE);
  redirect(signedIn ? '/messages' : '/sign-in');
}
