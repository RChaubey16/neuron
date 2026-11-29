import { Global, Logger, Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { APP_GUARD } from '@nestjs/core';
import { Redis } from 'ioredis';
import type { EnvironmentVariables } from '../config/env.validation.js';
import { IpRateLimitGuard } from './ip-rate-limit.guard.js';
import { RATE_LIMIT_REDIS, RateLimitService } from './rate-limit.service.js';

/** How long one rate-limit check may take before the request is let through. */
const COMMAND_TIMEOUT_MS = 500;

/**
 * Rate limiting: the per-IP limit as a global guard, and RateLimitService for
 * the API-key and email limits. Global, so guards and services anywhere can use it.
 */
@Global()
@Module({
  providers: [
    {
      provide: RATE_LIMIT_REDIS,
      inject: [ConfigService],
      // A connection of its own, separate from BullMQ's, that fails fast:
      // commands aren't buffered while Redis is down, and a slow one gives up
      // after COMMAND_TIMEOUT_MS, so a Redis problem can't hold requests up.
      useFactory: (config: ConfigService<EnvironmentVariables, true>) => {
        const redis = new Redis(config.get('REDIS_URL', { infer: true }), {
          enableOfflineQueue: false,
          commandTimeout: COMMAND_TIMEOUT_MS,
          maxRetriesPerRequest: 1,
        });
        // Without a listener, ioredis prints every connection error as unhandled.
        redis.on('error', (error: Error) => {
          Logger.warn(`Rate-limit Redis connection: ${error.message}`, 'RateLimitModule');
        });
        return redis;
      },
    },
    RateLimitService,
    { provide: APP_GUARD, useClass: IpRateLimitGuard },
  ],
  exports: [RateLimitService],
})
export class RateLimitModule {}
