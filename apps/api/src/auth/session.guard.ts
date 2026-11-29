import type { CanActivate, ExecutionContext } from '@nestjs/common';
import { Injectable, UnauthorizedException } from '@nestjs/common';
import { AuthService } from './auth.service.js';
import { SESSION_COOKIE } from './cookies.js';
import type { AuthenticatedRequest } from './request.js';

/** Allows requests from a signed-in dashboard user (session cookie). */
@Injectable()
export class SessionGuard implements CanActivate {
  constructor(private readonly auth: AuthService) {}

  /**
   * Lets the request through when its session cookie belongs to an allowed
   * user, and attaches that user to the request.
   *
   * @param context - The current request's execution context (ExecutionContext).
   * @returns Promise<boolean> - True when the session is valid.
   * @throws UnauthorizedException - When there's no session cookie, or it's invalid or expired.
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

    request.user = user;
    return true;
  }
}
