import { DASHBOARD_REQUEST_HEADER, SESSION_COOKIE } from '@neuron/core';
import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import { getConfig } from './config';

/** An error answer from the API, with its status and message. */
export class ApiError extends Error {
  override readonly name = 'ApiError';

  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

/** How long the dashboard waits for the API before showing an error. */
const API_TIMEOUT_MS = 10_000;

/**
 * Reads the message from an API error body. Nest sends `message` as a string,
 * or as a list for validation errors.
 *
 * @param body - The parsed response body (unknown).
 * @param fallback - What to say when the body has no message (string).
 * @returns string - The message.
 */
export function errorMessage(body: unknown, fallback: string): string {
  if (typeof body === 'object' && body !== null && 'message' in body) {
    const message = (body as { message: unknown }).message;
    if (typeof message === 'string') return message;
    if (Array.isArray(message)) return message.map(String).join('. ');
  }
  return fallback;
}

/**
 * Calls the API from the dashboard's server, forwarding the browser's session
 * cookie. Requests that change something carry the CSRF header the API
 * requires. A missing or expired session sends the browser to sign-in.
 *
 * @param path - The API path, e.g. `/api-keys` (string).
 * @param init - The method and JSON body, if any ({ method?: string; body?: unknown }, optional).
 * @returns Promise<T> - The parsed JSON response, or undefined for 204.
 * @throws ApiError - When the API answers with an error other than 401.
 */
export async function api<T>(
  path: string,
  init: { method?: string; body?: unknown } = {},
): Promise<T> {
  // Reading the cookies first also makes every page that calls the API render
  // per request, so nothing (including the API's address) is fixed at build time.
  const session = (await cookies()).get(SESSION_COOKIE)?.value;
  if (!session) redirect('/sign-in');
  const { apiUrl } = getConfig();

  const method = init.method ?? 'GET';
  const headers: Record<string, string> = {
    Accept: 'application/json',
    Cookie: `${SESSION_COOKIE}=${session}`,
  };
  if (method !== 'GET') headers[DASHBOARD_REQUEST_HEADER] = '1';
  if (init.body !== undefined) headers['Content-Type'] = 'application/json';

  let response: Response;
  try {
    response = await fetch(`${apiUrl}${path}`, {
      method,
      headers,
      body: init.body === undefined ? undefined : JSON.stringify(init.body),
      cache: 'no-store',
      signal: AbortSignal.timeout(API_TIMEOUT_MS),
    });
  } catch (error) {
    throw new ApiError(503, `The API can’t be reached right now (${String(error)})`);
  }

  if (response.status === 401) redirect('/sign-in?error=session_expired');
  if (response.status === 204) return undefined as T;

  const body: unknown = await response.json().catch(() => null);
  if (!response.ok) {
    throw new ApiError(response.status, errorMessage(body, `The API answered ${response.status}`));
  }
  return body as T;
}
