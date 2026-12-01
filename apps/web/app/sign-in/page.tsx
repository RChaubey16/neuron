import type { Metadata } from 'next';
import Link from 'next/link';
import { Logo } from '@/components/logo';
import { getConfig } from '@/lib/config';
import { signInErrorMessage } from '@/lib/format';

export const metadata: Metadata = { title: 'Sign in · Neuron' };

/** The sign-in page: a Google button, and the reason when a sign-in failed. */
export default async function SignInPage({
  searchParams,
}: {
  searchParams: Promise<{ error?: string | string[] }>;
}) {
  const error = signInErrorMessage((await searchParams).error);
  const { apiPublicUrl } = getConfig();

  return (
    <main className="sign-in">
      <div className="card sign-in-card">
        <Logo size={48} />
        <h1>Neuron</h1>
        <p className="muted">
          Sign in to manage API keys, preview templates and follow your emails.
        </p>
        {error ? (
          <p className="notice notice-error" role="alert">
            {error}
          </p>
        ) : null}
        {/* A plain link: the API runs the OAuth flow and sends the browser back here. */}
        <a className="button button-primary sign-in-button" href={`${apiPublicUrl}/auth/google`}>
          Sign in with Google
        </a>
        <p className="sign-in-docs">
          <Link href="/docs">Read the API docs</Link>
        </p>
      </div>
    </main>
  );
}
