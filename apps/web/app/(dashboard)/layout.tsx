import type { SessionUser } from '@neuron/core';
import type { ReactNode } from 'react';
import { signOut } from '@/app/actions';
import { Logo } from '@/components/logo';
import { NavLink } from '@/components/nav-link';
import { api } from '@/lib/api';

/**
 * The frame around every signed-in page: the product name, navigation, and
 * who is signed in. Loading the user also checks the session: without one,
 * the API client sends the browser to sign-in.
 */
export default async function DashboardLayout({ children }: { children: ReactNode }) {
  const user = await api<SessionUser>('/auth/me');

  return (
    <div className="shell">
      <header className="header">
        <div className="header-inner">
          <span className="brand">
            <Logo size={22} />
            Neuron
          </span>
          <nav className="nav" aria-label="Main">
            <NavLink href="/messages">Messages</NavLink>
            <NavLink href="/api-keys">API keys</NavLink>
            <NavLink href="/templates">Templates</NavLink>
          </nav>
          <div className="account">
            <span className="muted account-email">{user.email}</span>
            <form action={signOut}>
              <button type="submit" className="button button-quiet">
                Sign out
              </button>
            </form>
          </div>
        </div>
      </header>
      <main className="content">{children}</main>
    </div>
  );
}
