import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

let pathname = '/docs/authentication';
vi.mock('next/navigation', () => ({ usePathname: () => pathname }));

const { CodeTabs } = await import('./code-tabs');
const { CopyButton } = await import('./copy-button');
const { DocsShell } = await import('./docs-shell');
const { DocHeading, Endpoint, FieldList } = await import('./doc-blocks');

const SAMPLES = [
  { label: 'cURL', code: 'curl https://api.example.com' },
  { label: 'Node.js', code: "await fetch('https://api.example.com')" },
  { label: 'Python', code: 'requests.get("https://api.example.com")' },
];

beforeEach(() => localStorage.clear());

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe('DocsShell', () => {
  it('marks the current page and links its neighbours', () => {
    render(<DocsShell theme="system">page</DocsShell>);

    expect(screen.getByRole('link', { name: 'Authentication' }).getAttribute('aria-current')).toBe(
      'page',
    );
    expect(
      screen.getByRole('link', { name: 'Quickstart' }).getAttribute('aria-current'),
    ).toBeNull();
    const pager = screen.getByRole('navigation', { name: 'Previous and next pages' });
    expect(pager.textContent).toBe('PreviousQuickstartNextSend an email');
  });

  it('lists every group of pages', () => {
    render(<DocsShell theme="system">page</DocsShell>);

    for (const group of ['Getting started', 'Emails', 'Reference']) {
      expect(screen.getByText(group)).toBeTruthy();
    }
  });

  it('opens the menu as a drawer and closes it on Escape', () => {
    render(<DocsShell theme="system">page</DocsShell>);
    const sidebar = document.getElementById('sidebar')!;

    fireEvent.click(screen.getByRole('button', { name: 'Open menu' }));
    expect(sidebar.dataset['open']).toBe('true');

    fireEvent.keyDown(document, { key: 'Escape' });
    expect(sidebar.dataset['open']).toBe('false');
  });

  it('links to the dashboard', () => {
    render(<DocsShell theme="system">page</DocsShell>);

    expect(screen.getByRole('link', { name: 'Open the dashboard' }).getAttribute('href')).toBe('/');
  });

  it('shows no pager outside the docs list', () => {
    pathname = '/docs/unknown';
    render(<DocsShell theme="system">page</DocsShell>);
    pathname = '/docs/authentication';

    expect(screen.queryByRole('navigation', { name: 'Previous and next pages' })).toBeNull();
  });
});

describe('CodeTabs', () => {
  it('shows the first language until another is chosen', () => {
    render(<CodeTabs samples={SAMPLES} />);

    expect(screen.getByRole('tab', { name: 'cURL' }).getAttribute('aria-selected')).toBe('true');
    expect(screen.getByRole('tabpanel').textContent).toBe(SAMPLES[0]!.code);
  });

  it('switches every code block to the chosen language and remembers it', () => {
    render(
      <>
        <CodeTabs samples={SAMPLES} />
        <CodeTabs samples={SAMPLES} />
      </>,
    );

    fireEvent.click(screen.getAllByRole('tab', { name: 'Python' })[0]!);

    expect(screen.getAllByRole('tabpanel').map((panel) => panel.textContent)).toEqual([
      SAMPLES[2]!.code,
      SAMPLES[2]!.code,
    ]);
    expect(localStorage.getItem('neuron_docs_language')).toBe('Python');
  });

  it('moves between tabs with the arrow keys, wrapping around', () => {
    render(<CodeTabs samples={SAMPLES} />);

    fireEvent.click(screen.getByRole('tab', { name: 'cURL' }));
    fireEvent.keyDown(screen.getByRole('tablist'), { key: 'ArrowLeft' });

    expect(screen.getByRole('tab', { name: 'Python' }).getAttribute('aria-selected')).toBe('true');
    expect(document.activeElement?.textContent).toBe('Python');
  });

  it('keeps only the chosen tab in the tab order', () => {
    render(<CodeTabs samples={SAMPLES} />);
    fireEvent.click(screen.getByRole('tab', { name: 'cURL' }));

    const tabbable = screen.getAllByRole('tab').filter((tab) => tab.tabIndex === 0);
    expect(tabbable.map((tab) => tab.textContent)).toEqual(['cURL']);
  });
});

describe('CopyButton', () => {
  it('copies the text and says so for two seconds', async () => {
    vi.useFakeTimers();
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
    render(<CopyButton text="curl https://api.example.com" />);

    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Copy code' }));
    });

    expect(writeText).toHaveBeenCalledWith('curl https://api.example.com');
    expect(screen.getByRole('button', { name: 'Copied' })).toBeTruthy();

    act(() => vi.advanceTimersByTime(2_000));
    expect(screen.getByRole('button', { name: 'Copy code' })).toBeTruthy();
  });

  it('stays unchanged when the browser refuses to copy', async () => {
    const writeText = vi.fn().mockRejectedValue(new Error('denied'));
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
    render(<CopyButton text="x" />);

    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Copy code' }));
    });

    expect(screen.getByRole('button', { name: 'Copy code' })).toBeTruthy();
  });
});

describe('doc blocks', () => {
  it('gives a heading an anchor link to itself', () => {
    render(<DocHeading id="errors">Errors</DocHeading>);

    const heading = screen.getByRole('heading', { level: 2 });
    expect(heading.id).toBe('errors');
    expect(screen.getByRole('link', { name: 'Link to this section' }).getAttribute('href')).toBe(
      '#errors',
    );
  });

  it('shows an endpoint’s method and path', () => {
    render(<Endpoint method="POST" path="/v1/emails" />);

    expect(screen.getByText('POST').className).toBe('method method-post');
    expect(screen.getByText('/v1/emails')).toBeTruthy();
  });

  it('marks required fields', () => {
    render(
      <FieldList
        fields={[
          { name: 'to', type: 'string', required: true, description: 'The recipient.' },
          { name: 'text', type: 'string', description: 'Plain text.' },
        ]}
      />,
    );

    expect(screen.getAllByText('required')).toHaveLength(1);
    expect(screen.getByText('to').closest('dt')?.textContent).toBe('tostringrequired');
  });
});
