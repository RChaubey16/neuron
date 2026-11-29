import type { CookieOptions } from 'express';
import { NodeEnv, type EnvironmentVariables } from '../config/env.validation.js';

// Shared with the dashboard, which reads it to forward the session to the API.
export { SESSION_COOKIE } from '@neuron/core';
export const OAUTH_COOKIE = 'neuron_oauth';

export const SESSION_TTL_SECONDS = 7 * 24 * 60 * 60;
const OAUTH_TTL_SECONDS = 10 * 60;

type CookieEnv = Pick<EnvironmentVariables, 'NODE_ENV' | 'COOKIE_DOMAIN'>;

/**
 * Builds the options every Neuron cookie shares.
 *
 * @param env - NODE_ENV and COOKIE_DOMAIN from the config (CookieEnv).
 * @returns CookieOptions - HTTP-only, SameSite=Lax, and Secure in production.
 */
function baseOptions(env: CookieEnv): CookieOptions {
  return {
    httpOnly: true,
    // Plain http on localhost; HTTPS everywhere else.
    secure: env.NODE_ENV === NodeEnv.Production,
    // Sent on top-level navigations (Google's redirect back) and same-site
    // requests from the dashboard, never on cross-site POSTs.
    sameSite: 'lax',
  };
}

/**
 * Builds the options for the signed-in session cookie, shared with the
 * dashboard through COOKIE_DOMAIN.
 *
 * @param env - NODE_ENV and COOKIE_DOMAIN from the config (CookieEnv).
 * @returns CookieOptions - The shared options, plus the domain, path `/` and a 7-day lifetime.
 */
export function sessionCookieOptions(env: CookieEnv): CookieOptions {
  return {
    ...baseOptions(env),
    domain: env.COOKIE_DOMAIN,
    path: '/',
    maxAge: SESSION_TTL_SECONDS * 1000,
  };
}

/**
 * Builds the options for the OAuth cookie, which holds the state and PKCE
 * verifier between the redirect to Google and the callback. Signed so it can't
 * be tampered with, and scoped to /auth/google.
 *
 * @param env - NODE_ENV and COOKIE_DOMAIN from the config (CookieEnv).
 * @returns CookieOptions - The shared options, signed, with a 10-minute lifetime.
 */
export function oauthCookieOptions(env: CookieEnv): CookieOptions {
  return {
    ...baseOptions(env),
    signed: true,
    path: '/auth/google',
    maxAge: OAUTH_TTL_SECONDS * 1000,
  };
}

/**
 * Turns a cookie's options into options for clearCookie: the same domain and
 * path, without maxAge.
 *
 * @param options - The options the cookie was set with (CookieOptions).
 * @returns CookieOptions - A copy without maxAge.
 */
export function clearOptions(options: CookieOptions): CookieOptions {
  const cleared = { ...options };
  delete cleared.maxAge;
  return cleared;
}
