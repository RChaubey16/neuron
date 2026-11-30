import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

let pathname = '/messages';
vi.mock('next/navigation', () => ({ usePathname: () => pathname }));

const { EmailPreview } = await import('./email-preview');
const { Logo } = await import('./logo');
const { NavLink } = await import('./nav-link');
const { ListSkeleton, PageSkeleton } = await import('./page-skeleton');
const { StatusBadge } = await import('./status-badge');

afterEach(cleanup);

describe('EmailPreview', () => {
  it('shows the HTML in a frame that can’t run scripts or reach the dashboard', () => {
    render(<EmailPreview html="<p>Hi</p><script>alert(1)</script>" title="The email" />);

    const frame = screen.getByTitle('The email');
    expect(frame.tagName).toBe('IFRAME');
    expect(frame.getAttribute('sandbox')).toBe('');
    expect(frame.getAttribute('srcdoc')).toContain('<p>Hi</p>');
  });
});

describe('Logo', () => {
  it('is hidden from screen readers, since the name is always written next to it', () => {
    const { container } = render(<Logo />);

    const svg = container.querySelector('svg');
    expect(svg?.getAttribute('aria-hidden')).toBe('true');
    expect(svg?.getAttribute('width')).toBe('24');
  });

  it('draws the path in the text colour, so it follows light and dark mode', () => {
    const { container } = render(<Logo size={48} />);

    expect(container.querySelector('path')?.getAttribute('stroke')).toBe('currentColor');
    expect(container.querySelector('svg')?.getAttribute('width')).toBe('48');
  });
});

describe('StatusBadge', () => {
  it.each([
    ['sent', 'Sent'],
    ['failed', 'Failed'],
    ['queued', 'Queued'],
    ['sending', 'Sending'],
  ] as const)('labels %s', (status, label) => {
    render(<StatusBadge status={status} />);

    expect(screen.getByText(label).className).toBe(`badge badge-${status}`);
  });
});

describe('NavLink', () => {
  it('marks itself current on its page and the pages below it', () => {
    pathname = '/messages/0190f6a0-0000-7000-8000-000000000000';
    render(
      <>
        <NavLink href="/messages">Messages</NavLink>
        <NavLink href="/api-keys">API keys</NavLink>
      </>,
    );

    expect(screen.getByRole('link', { name: 'Messages' }).getAttribute('aria-current')).toBe(
      'page',
    );
    expect(screen.getByRole('link', { name: 'API keys' }).getAttribute('aria-current')).toBeNull();
  });

  it('does not mark a page whose path only starts the same way', () => {
    pathname = '/messages-archive';
    render(<NavLink href="/messages">Messages</NavLink>);

    expect(screen.getByRole('link', { name: 'Messages' }).getAttribute('aria-current')).toBeNull();
  });
});

describe('PageSkeleton and ListSkeleton', () => {
  it('tell screen readers the page is loading, and hide the placeholders from them', () => {
    const { container } = render(<PageSkeleton />);

    expect(screen.getByRole('status').textContent).toBe('Loading…');
    expect(container.querySelector('[aria-busy="true"]')).not.toBeNull();
    const placeholders = container.querySelectorAll('.skeleton');
    expect(placeholders.length).toBeGreaterThan(1);
    for (const placeholder of placeholders) {
      expect(placeholder.closest('[aria-hidden="true"]')).not.toBeNull();
    }
  });

  it('shows only the list placeholder inside a page that is already on screen', () => {
    const { container } = render(<ListSkeleton />);

    expect(screen.getByRole('status')).toBeTruthy();
    expect(container.querySelector('.skeleton-heading')).toBeNull();
    expect(container.querySelectorAll('.skeleton-line')).toHaveLength(5);
  });
});
