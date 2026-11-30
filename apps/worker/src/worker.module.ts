import { BullModule } from '@nestjs/bullmq';
import { Module } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { type EnvironmentVariables, validateEnv } from './config/env.validation.js';
import { HealthModule } from './health/health.module.js';
import { MaintenanceModule } from './maintenance/maintenance.module.js';
import { MessagesModule } from './messages/messages.module.js';
import { PrismaModule } from './prisma/prisma.module.js';

/**
 * The worker's root module: configuration, the database and the Redis
 * connection, shared by the feature modules that do the work.
 */
@Module({
  imports: [
    ConfigModule.forRoot({
      isGlobal: true,
      cache: true,
      // Local development reads the repo-root .env (scripts run from apps/worker).
      // In production the variables come from Coolify. Variables already set in
      // the environment take precedence over the file.
      envFilePath: ['../../.env'],
      validate: validateEnv,
    }),
    PrismaModule,
    BullModule.forRootAsync({
      inject: [ConfigService],
      useFactory: (config: ConfigService<EnvironmentVariables, true>) => {
        const url: string = config.get('REDIS_URL', { infer: true });
        return {
          // BullMQ workers hold blocking connections and must retry commands
          // forever across Redis restarts rather than give up.
          connection: { url, maxRetriesPerRequest: null },
        };
      },
    }),
    MessagesModule,
    MaintenanceModule,
    HealthModule,
  ],
})
export class WorkerModule {}
