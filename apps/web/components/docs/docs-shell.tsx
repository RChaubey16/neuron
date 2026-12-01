'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import type { ReactNode } from 'react';
import { DOCS_NAV, docsNeighbours } from '@/lib/docs';
import type { Theme } from '@/lib/theme';
import { CloseIcon, MenuIcon } from '../icons';
import { Logo } from '../logo';
import { ThemeToggle } from '../theme-toggle';
import { useDrawer } from '../use-drawer';

/**
 * The frame around every docs page: the docs' table of contents on the left,
 * the page beside it, and links to the previous and next pages below it. It
 * uses the dashboard's layout and drawer, and needs no sign-in.
 *
 * @param params - The theme the page was rendered with and the page
 *   ({ theme: Theme; children: ReactNode }).
 * @returns JSX.Element - The shell.
 */
export function DocsShell({ theme, children }: { theme: Theme; children: ReactNode }) {
  const pathname = usePathname();
  const { open, setOpen } = useDrawer();
  const { previous, next } = docsNeighbours(pathname);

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
        <Link href="/docs" className="brand brand-link">
          <Logo size={22} />
          Neuron <span className="docs-tag">Docs</span>
        </Link>
      </header>

      <aside id="sidebar" className="sidebar" data-open={open}>
        <Link href="/docs" className="sidebar-brand brand brand-link">
          <Logo size={24} />
          Neuron <span className="docs-tag">Docs</span>
        </Link>

        <nav className="sidebar-nav docs-nav" aria-label="Docs">
          {DOCS_NAV.map((group) => (
            <div key={group.title} className="nav-group">
              <p className="nav-group-title">{group.title}</p>
              {group.pages.map((page) => (
                <Link
                  key={page.href}
                  href={page.href}
                  className="nav-link"
                  aria-current={pathname === page.href ? 'page' : undefined}
                >
                  {page.title}
                </Link>
              ))}
            </div>
          ))}
        </nav>

        <div className="sidebar-footer">
          <ThemeToggle initial={theme} />
          <Link href="/" className="button docs-dashboard-link">
            Open the dashboard
          </Link>
        </div>
      </aside>

      {open ? <div className="scrim" aria-hidden="true" onClick={() => setOpen(false)} /> : null}

      <main className="content">
        {children}
        {previous || next ? (
          <nav className="docs-pager" aria-label="Previous and next pages">
            {previous ? (
              <Link href={previous.href} className="docs-pager-previous">
                <small>Previous</small>
                {previous.title}
              </Link>
            ) : null}
            {next ? (
              <Link href={next.href} className="docs-pager-next">
                <small>Next</small>
                {next.title}
              </Link>
            ) : null}
          </nav>
        ) : null}
      </main>
    </div>
  );
}
