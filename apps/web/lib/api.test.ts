import { DASHBOARD_REQUEST_HEADER } from '@neuron/core';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const cookieStore = { get: vi.fn() };
vi.mock('next/headers', () => ({ cookies: () => Promise.resolve(cookieStore) }));
vi.mock('next/navigation', () => ({
  redirect: (url: string) => {
    throw new Error(`redirect:${url}`);
  },
}));

const { api, ApiError, errorMessage } = await import('./api');

describe('api', () => {
  const fetchMock = vi.fn<typeof fetch>();

  beforeEach(() => {
    vi.stubGlobal('fetch', fetchMock);
    vi.stubEnv('API_URL', 'http://api.test');
    cookieStore.get.mockReturnValue({ value: 'session-token' });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
    fetchMock.mockReset();
  });

  const json = (status: number, body: unknown) =>
    new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

  it('forwards the session cookie and returns the JSON body', async () => {
    fetchMock.mockResolvedValue(json(200, { id: 'u1' }));

    await expect(api('/auth/me')).resolves.toEqual({ id: 'u1' });

    const [url, init] = fetchMock.mock.calls[0]!;
    expect(url).toBe('http://api.test/auth/me');
    expect(init?.method).toBe('GET');
    expect(init?.headers).toMatchObject({ Cookie: 'neuron_session=session-token' });
    expect(init?.headers).not.toHaveProperty(DASHBOARD_REQUEST_HEADER);
  });

  it('sends the CSRF header and a JSON body on writes', async () => {
    fetchMock.mockResolvedValue(json(201, { id: 'k1' }));

    await api('/api-keys', { method: 'POST', body: { name: 'production' } });

    const [, init] = fetchMock.mock.calls[0]!;
    expect(init?.headers).toMatchObject({
      [DASHBOARD_REQUEST_HEADER]: '1',
      'Content-Type': 'application/json',
    });
    expect(init?.body).toBe('{"name":"production"}');
  });

  it('returns nothing for 204', async () => {
    fetchMock.mockResolvedValue(new Response(null, { status: 204 }));

    await expect(api('/api-keys/k1', { method: 'DELETE' })).resolves.toBeUndefined();
  });

  it('sends the browser to sign-in without a session, without calling the API', async () => {
    cookieStore.get.mockReturnValue(undefined);

    await expect(api('/auth/me')).rejects.toThrow('redirect:/sign-in');
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('sends the browser to sign-in when the API says the session has ended', async () => {
    fetchMock.mockResolvedValue(json(401, { message: 'Session is invalid or has expired' }));

    await expect(api('/auth/me')).rejects.toThrow('redirect:/sign-in?error=session_expired');
  });

  it('throws an ApiError with the API’s message for other errors', async () => {
    fetchMock.mockResolvedValue(
      json(409, { message: 'You can have at most 25 active API keys. Revoke one first.' }),
    );

    const error = await api('/api-keys', { method: 'POST', body: { name: 'x' } }).catch(
      (e: unknown) => e,
    );

    expect(error).toBeInstanceOf(ApiError);
    expect(error).toMatchObject({ status: 409, message: expect.stringMatching(/at most 25/) });
  });

  it('throws a 503 ApiError when the API cannot be reached', async () => {
    fetchMock.mockRejectedValue(new TypeError('fetch failed'));

    await expect(api('/auth/me')).rejects.toMatchObject({
      status: 503,
      message: expect.stringMatching(/can’t be reached/),
    });
  });
});

describe('errorMessage', () => {
  it('reads a string message', () => {
    expect(errorMessage({ message: 'Not found' }, 'fallback')).toBe('Not found');
  });

  it('joins a list of validation messages', () => {
    expect(errorMessage({ message: ['name is too long', 'name is empty'] }, 'x')).toBe(
      'name is too long. name is empty',
    );
  });

  it.each([null, 'text', {}, { message: 42 }])('falls back for %j', (body) => {
    expect(errorMessage(body, 'fallback')).toBe('fallback');
  });
});
