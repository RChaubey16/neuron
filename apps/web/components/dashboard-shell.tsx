'use client';

import { usePathname } from 'next/navigation';
import { useEffect, useState, type ReactNode } from 'react';
import { signOut } from '@/app/actions';
import type { Theme } from '@/lib/theme';
import { CloseIcon, InboxIcon, KeyIcon, MenuIcon, SignOutIcon, TemplateIcon } from './icons';
import { Logo } from './logo';
import { NavLink } from './nav-link';
import { ThemeToggle } from './theme-toggle';

export interface DashboardShellProps {
  /** The signed-in user's email, shown at the bottom of the sidebar. */
  email: string;
  /** Their name from Google, if any. */
  name: string | null;
  /** The theme the page was rendered with. */
  theme: Theme;
  children: ReactNode;
}

/**
 * Works out the letter shown in the account's round badge.
 *
 * @param name - The user's name, if any (string | null).
 * @param email - Their email (string).
 * @returns string - The first letter of the name, or of the email, in upper case.
 */
export function initial(name: string | null, email: string): string {
  return (name?.trim() || email).charAt(0).toUpperCase();
}

/**
 * The frame around every signed-in page: a sidebar on the left with the
 * navigation, the theme switch and the account, and the page beside it. On
 * small screens the sidebar is a drawer, opened from a top bar, and it closes
 * when a page is chosen, on Escape, or on a tap outside it.
 *
 * @param params - The user, the theme and the page (DashboardShellProps).
 * @returns JSX.Element - The shell.
 */
export function DashboardShell({ email, name, theme, children }: DashboardShellProps) {
  const pathname = usePathname();
  // The page the menu was opened on. The menu is open only while that's still
  // the current page, so navigating closes it without an extra render.
  const [openedOn, setOpenedOn] = useState<string | null>(null);
  const open = openedOn === pathname;

  /**
   * Opens or closes the menu.
   *
   * @param next - True to open it (boolean).
   * @returns void - The menu's state is updated.
   */
  const setOpen = (next: boolean): void => setOpenedOn(next ? pathname : null);

  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setOpenedOn(null);
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [open]);

  return (
    <div className="app">
      <header className="topbar">
        <button
          type="button"
          className="icon-button"
          aria-label={open ? 'Close menu' : 'Open menu'}
          aria-expanded={open}
          aria-controls="sidebar"
          onClick={() => setOpen(!open)}
        >
          {open ? <CloseIcon /> : <MenuIcon />}
        </button>
        <span className="brand">
          <Logo size={22} />
          Neuron
        </span>
      </header>

      <aside id="sidebar" className="sidebar" data-open={open}>
        <div className="sidebar-brand brand">
          <Logo size={24} />
          Neuron
        </div>

        <nav className="sidebar-nav" aria-label="Main">
          <NavLink href="/messages">
            <InboxIcon />
            Messages
          </NavLink>
          <NavLink href="/api-keys">
            <KeyIcon />
            API keys
          </NavLink>
          <NavLink href="/templates">
            <TemplateIcon />
            Templates
          </NavLink>
        </nav>

        <div className="sidebar-footer">
          <ThemeToggle initial={theme} />
          <div className="account">
            <span className="avatar" aria-hidden="true">
              {initial(name, email)}
            </span>
            <span className="account-text">
              {name ? <span className="account-name">{name}</span> : null}
              <span className="account-email" title={email}>
                {email}
              </span>
            </span>
            <form action={signOut}>
              <button type="submit" className="icon-button" aria-label="Sign out" title="Sign out">
                <SignOutIcon />
              </button>
            </form>
          </div>
        </div>
      </aside>

      {open ? <div className="scrim" aria-hidden="true" onClick={() => setOpen(false)} /> : null}

      <main className="content">{children}</main>
    </div>
  );
}
