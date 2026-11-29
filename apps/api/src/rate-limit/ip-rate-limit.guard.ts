import type { CanActivate, ExecutionContext } from '@nestjs/common';
import { Injectable, SetMetadata } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { Request, Response } from 'express';
import { clientIp, rateLimitExceeded, setRateLimitHeaders } from './rate-limit.http.js';
import { RateLimitService } from './rate-limit.service.js';

const SKIP_IP_RATE_LIMIT = 'neuron:skip-ip-rate-limit';

/**
 * Leaves a controller or route out of the per-IP limit, e.g. the health check Docker calls.
 *
 * @returns CustomDecorator - The decorator to put on the controller or route.
 */
export const SkipIpRateLimit = () => SetMetadata(SKIP_IP_RATE_LIMIT, true);

/**
 * The per-IP limit, applied to every route as a global guard, so it runs
 * before any other guard. It's a backstop against abuse that rotates or
 * guesses API keys; the per-key limit is the one normal clients meet.
 */
@Injectable()
export class IpRateLimitGuard implements CanActivate {
  constructor(
    private readonly rateLimits: RateLimitService,
    private readonly reflector: Reflector,
  ) {}

  /**
   * Counts the request against its IP's limit, and sets the RateLimit-*
   * headers. API-key routes replace those headers with the per-key limit's.
   *
   * @param context - The current request's execution context (ExecutionContext).
   * @returns Promise<boolean> - True when the request is within the limit.
   * @throws RateLimitExceededException - When the IP has made too many requests.
   */
  async canActivate(context: ExecutionContext): Promise<boolean> {
    const skip = this.reflector.getAllAndOverride<boolean | undefined>(SKIP_IP_RATE_LIMIT, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (skip) return true;

    const http = context.switchToHttp();
    const result = await this.rateLimits.checkIp(clientIp(http.getRequest<Request>()));
    if (result && !result.allowed) {
      throw rateLimitExceeded(result, 'requests from this IP address');
    }
    setRateLimitHeaders(http.getResponse<Response>(), result);
    return true;
  }
}
