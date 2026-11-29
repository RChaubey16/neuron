import { ValidationPipe } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { NestExpressApplication } from '@nestjs/platform-express';
import cookieParser from 'cookie-parser';
import type { EnvironmentVariables } from './config/env.validation.js';

/**
 * Applies the app-wide setup shared by main.ts and the e2e tests, so tests run
 * against the same pipeline as production: body size limit, cookies, CORS and
 * request validation.
 *
 * @param app - The Nest application to configure, before it is started (NestExpressApplication).
 * @returns NestExpressApplication - The same application, configured.
 */
export function configureApp(app: NestExpressApplication): NestExpressApplication {
  const config = app.get<ConfigService<EnvironmentVariables, true>>(ConfigService);

  app.disable('x-powered-by');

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
