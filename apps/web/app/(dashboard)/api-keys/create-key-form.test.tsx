import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { CreateKeyState } from '@/app/actions';

const createApiKey = vi.fn<(previous: CreateKeyState, form: FormData) => Promise<CreateKeyState>>();
vi.mock('@/app/actions', () => ({ createApiKey }));

const { CreateKeyForm } = await import('./create-key-form');

const created: CreateKeyState = {
  status: 'created',
  key: {
    id: 'key-1',
    name: 'production',
    prefix: 'nrn_AbCdEfGh',
    key: `nrn_${'k'.repeat(43)}`,
    createdAt: '2026-11-29T12:00:00.000Z',
    lastUsedAt: null,
    revokedAt: null,
  },
};

/** Types a name and submits the form, waiting for the action to finish. */
async function submit(name: string): Promise<void> {
  fireEvent.change(screen.getByLabelText('Key name'), { target: { value: name } });
  await act(async () => {
    fireEvent.submit(screen.getByRole('button', { name: 'Create key' }).closest('form')!);
  });
}

describe('CreateKeyForm', () => {
  afterEach(() => {
    cleanup();
    createApiKey.mockReset();
  });

  it('shows the new key once it is created', async () => {
    createApiKey.mockResolvedValue(created);
    render(<CreateKeyForm activeKeyIds={['key-1']} />);

    await submit('production');

    expect(createApiKey.mock.calls[0]?.[1].get('name')).toBe('production');
    expect(screen.getByRole('status').textContent).toContain('production is ready');
    expect(screen.getByText(`nrn_${'k'.repeat(43)}`)).toBeDefined();
  });

  it('stops showing the key once it has been revoked', async () => {
    createApiKey.mockResolvedValue(created);
    const { rerender } = render(<CreateKeyForm activeKeyIds={['key-1']} />);
    await submit('production');

    // The page re-renders after the revoke, without the key among the active ones.
    rerender(<CreateKeyForm activeKeyIds={[]} />);

    expect(screen.queryByRole('status')).toBeNull();
    expect(screen.queryByText(`nrn_${'k'.repeat(43)}`)).toBeNull();
  });

  it('hides the key when dismissed', async () => {
    createApiKey.mockResolvedValue(created);
    render(<CreateKeyForm activeKeyIds={['key-1']} />);
    await submit('production');

    fireEvent.click(screen.getByRole('button', { name: 'Done' }));

    expect(screen.queryByRole('status')).toBeNull();
  });

  it('shows why a key could not be created', async () => {
    createApiKey.mockResolvedValue({
      status: 'error',
      message: 'You can have at most 25 active API keys. Revoke one first.',
    });
    render(<CreateKeyForm activeKeyIds={[]} />);

    await submit('one too many');

    expect(screen.getByRole('alert').textContent).toMatch(/at most 25 active API keys/);
  });
});
