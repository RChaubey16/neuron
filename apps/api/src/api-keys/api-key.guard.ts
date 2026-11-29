import type { CanActivate, ExecutionContext } from '@nestjs/common';
import { Injectable, UnauthorizedException } from '@nestjs/common';
import type { Response } from 'express';
import type { AuthenticatedRequest } from '../auth/request.js';
import { clientIp, rateLimitExceeded, setRateLimitHeaders } from '../rate-limit/rate-limit.http.js';
import { RateLimitService } from '../rate-limit/rate-limit.service.js';
import { ApiKeysService } from './api-keys.service.js';

const BEARER_PATTERN = /^Bearer\s+(\S+)\s*$/i;

/** Allows requests to the public API that send a valid `Authorization: Bearer <key>`. */
@Injectable()
export class ApiKeyGuard implements CanActivate {
  constructor(
    private readonly apiKeys: ApiKeysService,
    private readonly rateLimits: RateLimitService,
  ) {}

  /**
   * Lets the request through when it sends a valid API key within the key's
   * rate limit, attaches the key and its user to the request, and sets the
   * RateLimit-* headers for the key's limit.
   *
   * An IP that has sent too many invalid keys in the last minute is refused
   * before its key is even looked up, which slows down guessing. A missing
   * key isn't counted as a failure: it can't be a guess.
   *
   * @param context - The current request's execution context (ExecutionContext).
   * @returns Promise<boolean> - True when the key is valid and within its limit.
   * @throws UnauthorizedException - When the key is missing, malformed, unknown or revoked.
   * @throws RateLimitExceededException - When the IP has sent too many invalid
   *   keys, or the key has made too many requests.
   */
  async canActivate(context: ExecutionContext): Promise<boolean> {
    const http = context.switchToHttp();
    const request = http.getRequest<AuthenticatedRequest>();
    const response = http.getResponse<Response>();

    const header = request.headers.authorization;
    const rawKey = header ? BEARER_PATTERN.exec(header)?.[1] : undefined;

    if (!rawKey) {
      response.setHeader('WWW-Authenticate', 'Bearer');
      throw new UnauthorizedException('Missing API key. Send it as "Authorization: Bearer <key>".');
    }

    const ip = clientIp(request);
    const failures = await this.rateLimits.checkFailedAuth(ip);
    if (failures && !failures.allowed) {
      throw rateLimitExceeded(failures, 'requests with an invalid API key from this IP address');
    }

    const authenticated = await this.apiKeys.authenticate(rawKey);
    if (!authenticated) {
      await this.rateLimits.recordFailedAuth(ip);
      response.setHeader('WWW-Authenticate', 'Bearer error="invalid_token"');
      throw new UnauthorizedException('Invalid or revoked API key');
    }

    const keyLimit = await this.rateLimits.checkApiKey(authenticated.apiKey.id);
    if (keyLimit && !keyLimit.allowed) {
      throw rateLimitExceeded(keyLimit, 'requests for this API key');
    }
    setRateLimitHeaders(response, keyLimit);

    request.apiKey = authenticated.apiKey;
    request.user = authenticated.user;
    return true;
  }
}
