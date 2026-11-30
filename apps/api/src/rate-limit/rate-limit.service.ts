import { randomUUID } from 'node:crypto';
import type { OnModuleDestroy } from '@nestjs/common';
import { Inject, Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { Redis } from 'ioredis';
import type { EnvironmentVariables } from '../config/env.validation.js';
import { toError } from '../common/logging.js';

/** Injection token for the Redis connection the limits are counted in. */
export const RATE_LIMIT_REDIS = Symbol('RATE_LIMIT_REDIS');

/** Every rate-limit key starts with this, so they're easy to find and never clash with BullMQ's. */
export const RATE_LIMIT_KEY_PREFIX = 'ratelimit:';

const MINUTE_MS = 60_000;
const DAY_SECONDS = 24 * 60 * 60;

/** The limits in force. A plain object so tests can lower them without restarting the app. */
export interface RateLimits {
  apiKeyPerMinute: number;
  emailsPerDay: number;
  ipPerMinute: number;
  failedAuthPerMinute: number;
}

/** The state of one limit after a check, for the RateLimit-* and Retry-After headers. */
export interface RateLimitResult {
  allowed: boolean;
  limit: number;
  remaining: number;
  /** Seconds until a request will be allowed again (when refused), or until a slot frees up. */
  resetSeconds: number;
}

/** A counted email, which can be given back if it isn't sent after all. */
export interface EmailReservation {
  /** null when Redis couldn't be reached and the email wasn't counted. */
  result: RateLimitResult | null;
  /** Gives the email back to the day's quota. Safe to call more than once. */
  release(): Promise<void>;
}

type SlidingWindowMode = 'hit' | 'peek' | 'record';

/**
 * A sliding-window log in a sorted set: one entry per counted request, scored
 * by Redis's own clock, so every API instance counts the same way. Entries
 * older than the window are dropped first. `hit` counts the request if it's
 * under the limit, `peek` only reports, and `record` counts it regardless
 * (for failures, which are counted after the fact).
 *
 * Returns { allowed (1/0), count in the window, ms until the oldest entry leaves it }.
 */
const SLIDING_WINDOW_SCRIPT = `
local key = KEYS[1]
local limit = tonumber(ARGV[1])
local window = tonumber(ARGV[2])
local mode = ARGV[3]
local member = ARGV[4]
local time = redis.call('TIME')
local now = tonumber(time[1]) * 1000 + math.floor(tonumber(time[2]) / 1000)
redis.call('ZREMRANGEBYSCORE', key, '-inf', now - window)
local count = redis.call('ZCARD', key)
local allowed = 1
if mode == 'record' then
  redis.call('ZADD', key, now, member)
  count = count + 1
elseif count >= limit then
  allowed = 0
elseif mode == 'hit' then
  redis.call('ZADD', key, now, member)
  count = count + 1
end
local resetMs = 0
if count > 0 then
  redis.call('PEXPIRE', key, window)
  local oldest = redis.call('ZRANGE', key, 0, 0, 'WITHSCORES')
  resetMs = tonumber(oldest[2]) + window - now
end
return {allowed, count, resetMs}
`;

/**
 * A counter for one UTC day: counts the email if the day's total stays within
 * the limit. Returns { allowed (1/0), the day's count }.
 */
const DAILY_RESERVE_SCRIPT = `
local count = redis.call('INCR', KEYS[1])
if count == 1 then
  redis.call('EXPIRE', KEYS[1], tonumber(ARGV[2]))
end
if count > tonumber(ARGV[1]) then
  redis.call('DECR', KEYS[1])
  return {0, count - 1}
end
return {1, count}
`;

/** Gives one email back, never taking the counter below zero. */
const DAILY_RELEASE_SCRIPT = `
local count = tonumber(redis.call('GET', KEYS[1]) or '0')
if count > 0 then
  redis.call('DECR', KEYS[1])
end
return count
`;

/**
 * Counts requests and emails against the limits in docs/neuron-phase-1-plan.md,
 * in Redis so every API instance shares the counts.
 *
 * If Redis can't be reached, requests are allowed rather than refused, and the
 * error is logged: the limits protect against abuse, and failing closed would
 * turn a Redis outage into a full API outage. Sending email needs Redis for its
 * queue anyway, so POST /v1/emails still fails with 503 during one.
 */
@Injectable()
export class RateLimitService implements OnModuleDestroy {
  private readonly logger = new Logger(RateLimitService.name);
  readonly limits: RateLimits;

  constructor(
    @Inject(RATE_LIMIT_REDIS) private readonly redis: Redis,
    config: ConfigService<EnvironmentVariables, true>,
  ) {
    this.limits = {
      apiKeyPerMinute: config.get('RATE_LIMIT_API_KEY_PER_MINUTE', { infer: true }),
      emailsPerDay: config.get('RATE_LIMIT_EMAILS_PER_DAY', { infer: true }),
      ipPerMinute: config.get('RATE_LIMIT_IP_PER_MINUTE', { infer: true }),
      failedAuthPerMinute: config.get('RATE_LIMIT_FAILED_AUTH_PER_MINUTE', { infer: true }),
    };
  }

  /**
   * Counts a request from a client IP against the per-IP limit.
   *
   * @param ip - The client's IP address (string).
   * @returns Promise<RateLimitResult | null> - The limit's state, or null when
   *   Redis couldn't be reached (the request is allowed).
   */
  checkIp(ip: string): Promise<RateLimitResult | null> {
    return this.slidingWindow(`ip:${ip}`, this.limits.ipPerMinute, 'hit');
  }

  /**
   * Counts a request with a valid API key against the per-key limit.
   *
   * @param apiKeyId - ID of the API key (string).
   * @returns Promise<RateLimitResult | null> - The limit's state, or null when
   *   Redis couldn't be reached (the request is allowed).
   */
  checkApiKey(apiKeyId: string): Promise<RateLimitResult | null> {
    return this.slidingWindow(`key:${apiKeyId}`, this.limits.apiKeyPerMinute, 'hit');
  }

  /**
   * Checks whether a client IP has sent too many invalid API keys in the last
   * minute, without counting this request.
   *
   * @param ip - The client's IP address (string).
   * @returns Promise<RateLimitResult | null> - The limit's state (`allowed` is
   *   false when the IP is blocked), or null when Redis couldn't be reached.
   */
  checkFailedAuth(ip: string): Promise<RateLimitResult | null> {
    return this.slidingWindow(`auth-fail:${ip}`, this.limits.failedAuthPerMinute, 'peek');
  }

  /**
   * Counts a request with an invalid API key from a client IP.
   *
   * @param ip - The client's IP address (string).
   * @returns Promise<void> - Resolves once counted, or once the failure to count is logged.
   */
  async recordFailedAuth(ip: string): Promise<void> {
    await this.slidingWindow(`auth-fail:${ip}`, this.limits.failedAuthPerMinute, 'record');
  }

  /**
   * Counts one email against the user's quota for the current UTC day.
   *
   * @param userId - ID of the user sending the email (string).
   * @param now - The current time, which picks the day (Date, defaults to now).
   * @returns Promise<EmailReservation> - The quota's state, and a way to give the
   *   email back if it isn't sent. `result.allowed` is false when the quota is used up.
   */
  async reserveEmail(userId: string, now = new Date()): Promise<EmailReservation> {
    const key = `${RATE_LIMIT_KEY_PREFIX}emails:${userId}:${now.toISOString().slice(0, 10)}`;
    const limit = this.limits.emailsPerDay;
    const resetSeconds = secondsUntilNextUtcDay(now);

    let reply: unknown;
    try {
      reply = await this.redis.eval(
        DAILY_RESERVE_SCRIPT,
        1,
        key,
        limit,
        resetSeconds + DAY_SECONDS,
      );
    } catch (error) {
      this.logger.error('Could not check the daily email limit, allowing', toError(error));
      return { result: null, release: () => Promise.resolve() };
    }

    const [allowed, count] = reply as [number, number];
    let released = allowed !== 1;
    return {
      result: {
        allowed: allowed === 1,
        limit,
        remaining: Math.max(0, limit - count),
        resetSeconds,
      },
      release: async () => {
        if (released) return;
        released = true;
        try {
          await this.redis.eval(DAILY_RELEASE_SCRIPT, 1, key);
        } catch (error) {
          this.logger.error('Could not give an email back to the daily limit', toError(error));
        }
      },
    };
  }

  /**
   * Closes the Redis connection when the app shuts down.
   *
   * @returns Promise<void> - Resolves once the connection is closed.
   */
  async onModuleDestroy(): Promise<void> {
    await this.redis.quit().catch(() => this.redis.disconnect());
  }

  /**
   * Runs the sliding-window script for one key and limit, over one minute.
   *
   * @param name - The key's name after the prefix, e.g. `ip:203.0.113.7` (string).
   * @param limit - Requests allowed in the window (number).
   * @param mode - `hit`, `peek` or `record` (SlidingWindowMode).
   * @returns Promise<RateLimitResult | null> - The limit's state, or null when
   *   Redis couldn't be reached.
   */
  private async slidingWindow(
    name: string,
    limit: number,
    mode: SlidingWindowMode,
  ): Promise<RateLimitResult | null> {
    let reply: unknown;
    try {
      reply = await this.redis.eval(
        SLIDING_WINDOW_SCRIPT,
        1,
        `${RATE_LIMIT_KEY_PREFIX}${name}`,
        limit,
        MINUTE_MS,
        mode,
        randomUUID(),
      );
    } catch (error) {
      this.logger.error(`Could not check the rate limit for ${name}, allowing`, toError(error));
      return null;
    }

    const [allowed, count, resetMs] = reply as [number, number, number];
    return {
      allowed: allowed === 1,
      limit,
      remaining: Math.max(0, limit - count),
      resetSeconds: Math.max(allowed === 1 ? 0 : 1, Math.ceil(resetMs / 1000)),
    };
  }
}

/**
 * Works out how long is left in the current UTC day, when the daily email
 * quota starts again (the same time Resend's daily quota resets).
 *
 * @param now - The current time (Date).
 * @returns number - Whole seconds until the next 00:00 UTC, at least 1.
 */
export function secondsUntilNextUtcDay(now: Date): number {
  const next = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + 1);
  return Math.max(1, Math.ceil((next - now.getTime()) / 1000));
}
