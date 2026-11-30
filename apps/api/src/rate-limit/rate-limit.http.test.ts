import type { Request, Response } from 'express';
import { describe, expect, it, vi } from 'vitest';
import { clientIp, rateLimitExceeded, setRateLimitHeaders } from './rate-limit.http.js';

const refused = { allowed: false, limit: 60, remaining: 0, resetSeconds: 1 };

describe('rateLimitExceeded', () => {
  it('says how long to wait, in the singular for one second', () => {
    expect(rateLimitExceeded(refused, 'requests').message).toBe(
      'Too many requests. Try again in 1 second.',
    );
  });

  it('says how long to wait, in the plural otherwise', () => {
    expect(rateLimitExceeded({ ...refused, resetSeconds: 42 }, 'requests').message).toBe(
      'Too many requests. Try again in 42 seconds.',
    );
  });

  it('is a 429 carrying the limit’s state', () => {
    const exception = rateLimitExceeded(refused, 'requests');

    expect(exception.getStatus()).toBe(429);
    expect(exception.result).toBe(refused);
  });
});

describe('setRateLimitHeaders', () => {
  it('sets nothing when the limit could not be checked', () => {
    const setHeader = vi.fn();

    setRateLimitHeaders({ setHeader } as unknown as Response, null);

    expect(setHeader).not.toHaveBeenCalled();
  });
});

describe('clientIp', () => {
  it('uses the socket address when Express has no IP', () => {
    const req = { ip: undefined, socket: { remoteAddress: '198.51.100.7' } } as unknown as Request;

    expect(clientIp(req)).toBe('198.51.100.7');
  });

  it('falls back to unknown when there is no address at all', () => {
    const req = { ip: undefined, socket: {} } as unknown as Request;

    expect(clientIp(req)).toBe('unknown');
  });
});
