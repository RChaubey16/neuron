import type { CanActivate, ExecutionContext } from '@nestjs/common';
import { ForbiddenException, Injectable, UnauthorizedException } from '@nestjs/common';
import { DASHBOARD_REQUEST_HEADER } from '@neuron/core';
import { AuthService } from './auth.service.js';
import { SESSION_COOKIE } from './cookies.js';
import type { AuthenticatedRequest } from './request.js';

/** Methods that only read, which need no CSRF header. */
const SAFE_METHODS: ReadonlySet<string> = new Set(['GET', 'HEAD', 'OPTIONS']);

/** Allows requests from a signed-in dashboard user (session cookie). */
@Injectable()
export class SessionGuard implements CanActivate {
  constructor(private readonly auth: AuthService) {}

  /**
   * Lets the request through when its session cookie belongs to an allowed
   * user, and attaches that user to the request. A request that changes
   * something must also carry the X-Neuron-Dashboard header, which a
   * cross-site page can't add (see DASHBOARD_REQUEST_HEADER in packages/core).
   *
   * @param context - The current request's execution context (ExecutionContext).
   * @returns Promise<boolean> - True when the session is valid.
   * @throws UnauthorizedException - When there's no session cookie, or it's invalid or expired.
   * @throws ForbiddenException - When a request that changes something lacks the header.
   */
  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest<AuthenticatedRequest>();
    const token: unknown = request.cookies?.[SESSION_COOKIE];

    if (typeof token !== 'string' || token.length === 0) {
      throw new UnauthorizedException('Not signed in');
    }

    const user = await this.auth.getUserFromSession(token);
    if (!user) {
      throw new UnauthorizedException('Session is invalid or has expired');
    }

    if (!SAFE_METHODS.has(request.method) && request.get(DASHBOARD_REQUEST_HEADER) !== '1') {
      throw new ForbiddenException(
        `Requests that change something need the ${DASHBOARD_REQUEST_HEADER}: 1 header`,
      );
    }

    request.user = user;
    return true;
  }
}
