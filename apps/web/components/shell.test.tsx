import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

let pathname = '/messages';
vi.mock('next/navigation', () => ({ usePathname: () => pathname }));
vi.mock('@/app/actions', () => ({ signOut: vi.fn() }));

const { applyTheme, ThemeToggle } = await import('./theme-toggle');
const { DashboardShell, initial } = await import('./dashboard-shell');

afterEach(() => {
  cleanup();
  delete document.documentElement.dataset['theme'];
  document.cookie = 'neuron_theme=; Path=/; Max-Age=0';
});

describe('applyTheme', () => {
  it('sets a chosen theme on <html> and remembers it in a cookie', () => {
    applyTheme('dark');

    expect(document.documentElement.dataset['theme']).toBe('dark');
    expect(document.cookie).toContain('neuron_theme=dark');
  });

  it('removes the attribute for system, so the OS decides', () => {
    applyTheme('light');
    applyTheme('system');

    expect(document.documentElement.dataset['theme']).toBeUndefined();
    expect(document.cookie).toContain('neuron_theme=system');
  });
});

describe('ThemeToggle', () => {
  it('marks the current theme and switches on click', () => {
    render(<ThemeToggle initial="system" />);
    expect(screen.getByRole('radio', { name: 'System' }).getAttribute('aria-checked')).toBe('true');

    fireEvent.click(screen.getByRole('radio', { name: 'Dark' }));

    expect(screen.getByRole('radio', { name: 'Dark' }).getAttribute('aria-checked')).toBe('true');
    expect(screen.getByRole('radio', { name: 'System' }).getAttribute('aria-checked')).toBe(
      'false',
    );
    expect(document.documentElement.dataset['theme']).toBe('dark');
  });

  it('keeps only the chosen option in the tab order', () => {
    render(<ThemeToggle initial="light" />);

    const tabbable = screen.getAllByRole('radio').filter((radio) => radio.tabIndex === 0);
    expect(tabbable.map((radio) => radio.getAttribute('aria-label'))).toEqual(['Light']);
  });

  it('moves between options with the arrow keys, wrapping around', () => {
    render(<ThemeToggle initial="dark" />);

    fireEvent.keyDown(screen.getByRole('radiogroup'), { key: 'ArrowRight' });
    expect(screen.getByRole('radio', { name: 'System' }).getAttribute('aria-checked')).toBe('true');
    expect(document.activeElement?.getAttribute('aria-label')).toBe('System');

    fireEvent.keyDown(screen.getByRole('radiogroup'), { key: 'ArrowLeft' });
    expect(screen.getByRole('radio', { name: 'Dark' }).getAttribute('aria-checked')).toBe('true');
  });
});

describe('DashboardShell', () => {
  const renderShell = () =>
    render(
      <DashboardShell email="ada@example.com" name="Ada Lovelace" theme="system">
        <section>Page content</section>
      </DashboardShell>,
    );

  it('shows the navigation, the page and who is signed in', () => {
    renderShell();

    const nav = screen.getByRole('navigation', { name: 'Main' });
    expect(nav.textContent).toContain('Messages');
    expect(nav.textContent).toContain('API keys');
    expect(nav.textContent).toContain('Templates');
    expect(screen.getByText('Page content')).toBeDefined();
    expect(screen.getByText('Ada Lovelace')).toBeDefined();
    expect(screen.getByText('ada@example.com')).toBeDefined();
    expect(screen.getByRole('button', { name: 'Sign out' })).toBeDefined();
  });

  it('opens and closes the menu on small screens', () => {
    renderShell();
    const sidebar = document.getElementById('sidebar')!;
    expect(sidebar.dataset['open']).toBe('false');

    fireEvent.click(screen.getByRole('button', { name: 'Open menu' }));
    expect(sidebar.dataset['open']).toBe('true');
    expect(screen.getByRole('button', { name: 'Close menu' }).getAttribute('aria-expanded')).toBe(
      'true',
    );

    fireEvent.keyDown(document, { key: 'Escape' });
    expect(sidebar.dataset['open']).toBe('false');
  });

  it('closes the menu when the page changes', () => {
    const view = renderShell();
    fireEvent.click(screen.getByRole('button', { name: 'Open menu' }));

    pathname = '/api-keys';
    view.rerender(
      <DashboardShell email="ada@example.com" name="Ada Lovelace" theme="system">
        <section>Another page</section>
      </DashboardShell>,
    );

    expect(document.getElementById('sidebar')!.dataset['open']).toBe('false');
  });
});

describe('initial', () => {
  it('uses the first letter of the name, or of the email', () => {
    expect(initial('ada lovelace', 'x@example.com')).toBe('A');
    expect(initial(null, 'grace@example.com')).toBe('G');
    expect(initial('  ', 'linus@example.com')).toBe('L');
  });
});
