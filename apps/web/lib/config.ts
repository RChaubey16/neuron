/** The dashboard's settings, read from the environment at request time (not baked in at build). */
export interface DashboardConfig {
  /** Where the dashboard's server reaches the API, e.g. `http://api:4000` inside Docker. */
  apiUrl: string;
  /** The API's address in the browser, for the Google sign-in link. */
  apiPublicUrl: string;
  /** The session cookie's domain, so signing out can clear it, e.g. `.neuron.example.com`. */
  cookieDomain: string | undefined;
}

/** Where the API runs in local development. */
const LOCAL_API_URL = 'http://localhost:4000';

/**
 * Reads and checks one URL setting.
 *
 * @param name - The environment variable's name, for the error message (string).
 * @param value - Its value (string).
 * @returns string - The URL without a trailing slash.
 * @throws Error - When the value isn't an http or https URL.
 */
function readUrl(name: string, value: string): string {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    throw new Error(`${name} must be an http or https URL, got "${value}"`);
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    throw new Error(`${name} must be an http or https URL, got "${value}"`);
  }
  return url.toString().replace(/\/$/, '');
}

/**
 * Reads the dashboard's settings. In development, the API defaults to
 * localhost; in production API_URL is required, so a missing setting fails
 * loudly instead of pointing the dashboard at the wrong place.
 *
 * @param env - The environment to read (Record<string, string | undefined>, defaults to process.env).
 * @returns DashboardConfig - The settings.
 * @throws Error - When API_URL is missing in production, or a URL is invalid.
 */
export function getConfig(env: Record<string, string | undefined> = process.env): DashboardConfig {
  const rawApiUrl =
    env['API_URL'] ?? (env['NODE_ENV'] === 'production' ? undefined : LOCAL_API_URL);
  if (!rawApiUrl) {
    throw new Error('API_URL must be set: the address the dashboard uses to reach the API');
  }
  const apiUrl = readUrl('API_URL', rawApiUrl);
  const apiPublicUrl = env['API_PUBLIC_URL']
    ? readUrl('API_PUBLIC_URL', env['API_PUBLIC_URL'])
    : apiUrl;
  const cookieDomain = env['COOKIE_DOMAIN']?.trim() || undefined;
  return { apiUrl, apiPublicUrl, cookieDomain };
}
