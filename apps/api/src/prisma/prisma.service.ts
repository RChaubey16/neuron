import type { OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { createPrismaAdapter, PrismaClient } from '@neuron/db';
import type { EnvironmentVariables } from '../config/env.validation.js';

@Injectable()
export class PrismaService extends PrismaClient implements OnModuleInit, OnModuleDestroy {
  constructor(config: ConfigService<EnvironmentVariables, true>) {
    super({ adapter: createPrismaAdapter(config.get('DATABASE_URL', { infer: true })) });
  }

  /**
   * Connects at startup, so a wrong DATABASE_URL stops the app instead of
   * failing the first request.
   *
   * @returns Promise<void> - Resolves once connected.
   */
  async onModuleInit(): Promise<void> {
    await this.$connect();
  }

  /**
   * Closes the database connections when the app shuts down.
   *
   * @returns Promise<void> - Resolves once disconnected.
   */
  async onModuleDestroy(): Promise<void> {
    await this.$disconnect();
  }

  /**
   * Checks that the database answers a trivial query.
   *
   * @returns Promise<void> - Resolves when the database answers.
   * @throws Error - When the database can't be reached.
   */
  async ping(): Promise<void> {
    await this.$queryRaw`SELECT 1`;
  }
}
