import { ValidationPipe } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { NestExpressApplication } from '@nestjs/platform-express';
import cookieParser from 'cookie-parser';
import type { EnvironmentVariables } from './config/env.validation.js';
import { RateLimitExceptionFilter } from './rate-limit/rate-limit.http.js';

/**
 * Applies the app-wide setup shared by main.ts and the e2e tests, so tests run
 * against the same pipeline as production: proxy trust, body size limit,
 * cookies, CORS, request validation and the 429 response for rate limits.
 *
 * @param app - The Nest application to configure, before it is started (NestExpressApplication).
 * @returns NestExpressApplication - The same application, configured.
 */
export function configureApp(app: NestExpressApplication): NestExpressApplication {
  const config = app.get<ConfigService<EnvironmentVariables, true>>(ConfigService);

  app.disable('x-powered-by');

  // Behind Coolify's proxy, the client's IP is in X-Forwarded-For. Trusting
  // exactly that many hops makes req.ip the client's address for the per-IP
  // limits, without letting a client spoof it by sending the header itself.
  app.set('trust proxy', config.get('TRUST_PROXY_HOPS', { infer: true }));

  // Express's default JSON limit is 100 KB; emails can carry up to 512 KiB of
  // HTML plus a text version. Larger bodies get 413 Payload Too Large.
  app.useBodyParser('json', { limit: '1mb' });
  app.enableShutdownHooks();

  // The secret signs cookies that must not be tampered with (the OAuth state cookie).
  app.use(cookieParser(config.get('SESSION_SECRET', { infer: true })));

  // Only the dashboard may call the API from a browser, with its session cookie.
  // Public API clients call from servers, where CORS doesn't apply.
  app.enableCors({
    origin: new URL(config.get('WEB_URL', { infer: true })).origin,
    credentials: true,
  });

  app.useGlobalFilters(new RateLimitExceptionFilter());

  app.useGlobalPipes(
    new ValidationPipe({
      // Strip properties that have no decorator, and reject requests that send them.
      whitelist: true,
      forbidNonWhitelisted: true,
      transform: true,
    }),
  );
  return app;
}
