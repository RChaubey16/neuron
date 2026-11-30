import { Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { AppModule } from './app.module.js';
import { configureApp } from './app.setup.js';
import { createLogger, toError } from './common/logging.js';
import type { EnvironmentVariables } from './config/env.validation.js';

/**
 * Creates the API, applies the shared setup and starts listening on API_PORT.
 *
 * @returns Promise<void> - Resolves once the server is listening.
 */
async function bootstrap(): Promise<void> {
  const app = configureApp(
    await NestFactory.create<NestExpressApplication>(AppModule, {
      logger: createLogger(process.env.NODE_ENV),
    }),
  );
  const config = app.get<ConfigService<EnvironmentVariables, true>>(ConfigService);
  const port = config.get('API_PORT', { infer: true });

  await app.listen(port);
  Logger.log(`API listening on port ${port}`, 'Bootstrap');
}

bootstrap().catch((error: unknown) => {
  Logger.error('API failed to start', toError(error), 'Bootstrap');
  process.exit(1);
});
