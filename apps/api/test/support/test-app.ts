import { getQueueToken } from '@nestjs/bullmq';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { Test } from '@nestjs/testing';
import { DASHBOARD_REQUEST_HEADER, EMAIL_QUEUE, type SendEmailJobData } from '@neuron/core';
import type { User } from '@neuron/db';
import type { Queue } from 'bullmq';
import { vi } from 'vitest';
import { generateApiKey } from '../../src/api-keys/api-key.js';
import { AppModule } from '../../src/app.module.js';
import { configureApp } from '../../src/app.setup.js';
import { AuthService } from '../../src/auth/auth.service.js';
import { SESSION_COOKIE } from '../../src/auth/cookies.js';
import type {
  GoogleAuthorizationRequest,
  GoogleProfile,
} from '../../src/auth/google-oauth.service.js';
import { GoogleOAuthService } from '../../src/auth/google-oauth.service.js';
import { PrismaService } from '../../src/prisma/prisma.service.js';
import {
  RATE_LIMIT_KEY_PREFIX,
  RATE_LIMIT_REDIS,
  RateLimitService,
} from '../../src/rate-limit/rate-limit.service.js';
import type { Redis } from 'ioredis';
import { TEST_ALLOWED_EMAIL } from './test-env.mjs';

export const FAKE_GOOGLE_URL = 'https://accounts.google.com/o/oauth2/v2/auth?fake=1';
export const FAKE_STATE = 'fake-state-value';
export const FAKE_CODE_VERIFIER = 'fake-code-verifier';

/** Stands in for Google: the tests decide what profile (or error) comes back. */
export class FakeGoogleOAuthService {
  createAuthorizationRequest = vi.fn((): Promise<GoogleAuthorizationRequest> =>
    Promise.resolve({ url: FAKE_GOOGLE_URL, state: FAKE_STATE, codeVerifier: FAKE_CODE_VERIFIER }),
  );

  getProfile = vi.fn((_code: string, _codeVerifier: string): Promise<GoogleProfile> =>
    Promise.resolve(googleProfile()),
  );
}

/**
 * Builds the Google profile the fake Google service returns.
 *
 * @param overrides - Fields to change from the default allowed, verified profile (Partial<GoogleProfile>).
 * @returns GoogleProfile - The profile.
 */
export function googleProfile(overrides: Partial<GoogleProfile> = {}): GoogleProfile {
  return {
    googleId: 'google-user-1',
    email: TEST_ALLOWED_EMAIL,
    emailVerified: true,
    name: 'Test User',
    avatarUrl: 'https://example.com/avatar.png',
    ...overrides,
  };
}

export interface TestApp {
  app: NestExpressApplication;
  prisma: PrismaService;
  google: FakeGoogleOAuthService;
  auth: AuthService;
  emailQueue: Queue<SendEmailJobData>;
  rateLimits: RateLimitService;
  redis: Redis;
}

/**
 * Starts the real API app against the test database and Redis, with Google
 * replaced by a fake.
 *
 * @returns Promise<TestApp> - The app and the services tests use directly.
 */
export async function createTestApp(): Promise<TestApp> {
  const google = new FakeGoogleOAuthService();
  const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
    .overrideProvider(GoogleOAuthService)
    .useValue(google)
    .compile();

  const app = configureApp(moduleRef.createNestApplication<NestExpressApplication>());
  await app.init();

  return {
    app,
    prisma: app.get(PrismaService),
    google,
    auth: app.get(AuthService),
    emailQueue: app.get<Queue<SendEmailJobData>>(getQueueToken(EMAIL_QUEUE)),
    rateLimits: app.get(RateLimitService),
    redis: app.get<Redis>(RATE_LIMIT_REDIS),
  };
}

/**
 * Empties every table, so each test starts from a clean database.
 *
 * @param prisma - The app's Prisma client (PrismaService).
 * @returns Promise<void> - Resolves once the tables are empty.
 */
export async function resetDatabase(prisma: PrismaService): Promise<void> {
  await prisma.$executeRawUnsafe('TRUNCATE TABLE "messages", "api_keys", "users" CASCADE');
}

/**
 * Removes every job from the queue (in the test Redis database).
 *
 * @param queue - The queue to empty (Queue).
 * @returns Promise<void> - Resolves once the queue is empty.
 */
export async function resetQueue(queue: Queue): Promise<void> {
  await queue.obliterate({ force: true });
}

let userCounter = 0;

/**
 * Deletes every rate-limit counter (in the test Redis database), so each test
 * starts with full limits.
 *
 * @param redis - The rate limiter's Redis connection (Redis).
 * @returns Promise<void> - Resolves once the counters are gone.
 */
export async function resetRateLimits(redis: Redis): Promise<void> {
  const keys = await redis.keys(`${RATE_LIMIT_KEY_PREFIX}*`);
  if (keys.length > 0) await redis.del(...keys);
}

/**
 * Creates a user, with a unique Google ID each time.
 *
 * @param prisma - The app's Prisma client (PrismaService).
 * @param overrides - Email or Google ID to use instead of the defaults (Partial<Pick<User, 'email' | 'googleId'>>).
 * @returns Promise<User> - The created user.
 */
export async function createUser(
  prisma: PrismaService,
  overrides: Partial<Pick<User, 'email' | 'googleId'>> = {},
): Promise<User> {
  userCounter += 1;
  return prisma.user.create({
    data: {
      googleId: overrides.googleId ?? `google-${userCounter}`,
      email: overrides.email ?? TEST_ALLOWED_EMAIL,
      name: 'Test User',
    },
  });
}

/**
 * Creates an API key for the user.
 *
 * @param prisma - The app's Prisma client (PrismaService).
 * @param userId - ID of the user the key belongs to (string).
 * @param name - The key's name (string, defaults to `test`).
 * @returns Promise<{ id: string; key: string }> - The key's ID and the full key to send.
 */
export async function createApiKey(
  prisma: PrismaService,
  userId: string,
  name = 'test',
): Promise<{ id: string; key: string }> {
  const { key, prefix, hash } = generateApiKey();
  const created = await prisma.apiKey.create({
    data: { userId, name, prefix, keyHash: hash },
  });
  return { id: created.id, key };
}

/**
 * Builds a Cookie header value for a signed-in session as this user.
 *
 * @param auth - The app's AuthService, which signs the token (AuthService).
 * @param user - The user to sign in as; only its ID is used (Pick<User, 'id'>).
 * @returns Promise<string> - The `neuron_session=<token>` header value.
 */
export async function sessionCookie(auth: AuthService, user: Pick<User, 'id'>): Promise<string> {
  return `${SESSION_COOKIE}=${await auth.createSessionToken(user)}`;
}

/**
 * Builds the headers the dashboard sends: the session cookie, and the CSRF
 * header that requests which change something need.
 *
 * @param cookie - A Cookie header value from sessionCookie (string).
 * @returns Record<string, string> - The headers, for supertest's `.set()`.
 */
export function dashboardHeaders(cookie: string): Record<string, string> {
  return { Cookie: cookie, [DASHBOARD_REQUEST_HEADER]: '1' };
}

/**
 * Reads the Set-Cookie headers from a supertest response.
 *
 * @param headers - The response headers (Record<string, unknown>).
 * @returns string[] - The Set-Cookie values, always as an array.
 */
export function setCookies(headers: Record<string, unknown>): string[] {
  const value = headers['set-cookie'];
  if (Array.isArray(value)) return value.map(String);
  return typeof value === 'string' ? [value] : [];
}
