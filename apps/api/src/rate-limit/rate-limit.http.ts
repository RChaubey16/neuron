import type { ArgumentsHost, ExceptionFilter } from '@nestjs/common';
import { Catch, HttpException, HttpStatus } from '@nestjs/common';
import type { Request, Response } from 'express';
import type { RateLimitResult } from './rate-limit.service.js';

/** Thrown when a rate limit is hit. RateLimitExceptionFilter turns it into a 429 with headers. */
export class RateLimitExceededException extends HttpException {
  constructor(
    readonly result: RateLimitResult,
    message: string,
  ) {
    super(
      { message, error: 'Too Many Requests', statusCode: HttpStatus.TOO_MANY_REQUESTS },
      HttpStatus.TOO_MANY_REQUESTS,
    );
  }
}

/**
 * Sets the RateLimit-Limit, RateLimit-Remaining and RateLimit-Reset headers,
 * so clients can slow down before they hit the limit.
 *
 * @param res - The response to add the headers to (Response).
 * @param result - The limit's state, or null when it couldn't be checked (RateLimitResult | null).
 * @returns void - The headers are set, or left out when the limit couldn't be checked.
 */
export function setRateLimitHeaders(res: Response, result: RateLimitResult | null): void {
  if (!result) return;
  res.setHeader('RateLimit-Limit', String(result.limit));
  res.setHeader('RateLimit-Remaining', String(result.remaining));
  res.setHeader('RateLimit-Reset', String(result.resetSeconds));
}

/**
 * Builds the exception for a refused request, after checking the limit refused it.
 *
 * @param result - The limit's state (RateLimitResult).
 * @param what - What was limited, for the message, e.g. `requests for this API key` (string).
 * @returns RateLimitExceededException - The exception to throw.
 */
export function rateLimitExceeded(
  result: RateLimitResult,
  what: string,
): RateLimitExceededException {
  const wait = result.resetSeconds === 1 ? '1 second' : `${result.resetSeconds} seconds`;
  return new RateLimitExceededException(result, `Too many ${what}. Try again in ${wait}.`);
}

/** Sends every RateLimitExceededException as a 429 with Retry-After and the RateLimit-* headers. */
@Catch(RateLimitExceededException)
export class RateLimitExceptionFilter implements ExceptionFilter {
  /**
   * Sends the 429 response.
   *
   * @param exception - The exception that was thrown (RateLimitExceededException).
   * @param host - The current request's context (ArgumentsHost).
   * @returns void - The response is sent.
   */
  catch(exception: RateLimitExceededException, host: ArgumentsHost): void {
    const res = host.switchToHttp().getResponse<Response>();
    setRateLimitHeaders(res, exception.result);
    res.setHeader('Retry-After', String(exception.result.resetSeconds));
    res.status(exception.getStatus()).json(exception.getResponse());
  }
}

/**
 * Reads the client's IP address. Behind a proxy this is only right when
 * TRUST_PROXY_HOPS matches the number of proxies, so Express reads it from
 * X-Forwarded-For; otherwise every client looks like the proxy.
 *
 * @param req - The incoming request (Request).
 * @returns string - The client's IP, or `unknown` when the socket has none.
 */
export function clientIp(req: Request): string {
  return req.ip ?? req.socket.remoteAddress ?? 'unknown';
}
