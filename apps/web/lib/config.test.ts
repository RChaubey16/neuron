import { describe, expect, it } from 'vitest';
import { getConfig } from './config';

describe('getConfig', () => {
  it('uses the local API in development when API_URL is not set', () => {
    expect(getConfig({ NODE_ENV: 'development' })).toEqual({
      apiUrl: 'http://localhost:4000',
      apiPublicUrl: 'http://localhost:4000',
      cookieDomain: undefined,
    });
  });

  it('requires API_URL in production', () => {
    expect(() => getConfig({ NODE_ENV: 'production' })).toThrow(/API_URL must be set/);
  });

  it('reads every setting, dropping a trailing slash', () => {
    expect(
      getConfig({
        NODE_ENV: 'production',
        API_URL: 'http://api:4000/',
        API_PUBLIC_URL: 'https://api.neuron.example.com/',
        COOKIE_DOMAIN: '.neuron.example.com',
      }),
    ).toEqual({
      apiUrl: 'http://api:4000',
      apiPublicUrl: 'https://api.neuron.example.com',
      cookieDomain: '.neuron.example.com',
    });
  });

  it('uses API_URL in the browser too when API_PUBLIC_URL is not set', () => {
    expect(getConfig({ API_URL: 'https://api.neuron.example.com' }).apiPublicUrl).toBe(
      'https://api.neuron.example.com',
    );
  });

  it('treats a blank COOKIE_DOMAIN as unset', () => {
    expect(getConfig({ COOKIE_DOMAIN: '  ' }).cookieDomain).toBeUndefined();
  });

  it.each(['not a url', 'ftp://api.example.com', 'javascript:alert(1)'])(
    'rejects API_URL=%j',
    (value) => {
      expect(() => getConfig({ API_URL: value })).toThrow(/API_URL must be an http or https URL/);
    },
  );

  it('rejects an invalid API_PUBLIC_URL', () => {
    expect(() => getConfig({ API_PUBLIC_URL: 'nope' })).toThrow(/API_PUBLIC_URL/);
  });
});
