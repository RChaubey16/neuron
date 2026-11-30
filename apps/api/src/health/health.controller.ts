import { Controller, Get, Logger, ServiceUnavailableException } from '@nestjs/common';
import { withTimeout } from '../common/with-timeout.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { RedisHealthService } from '../queues/redis-health.service.js';
import { SkipIpRateLimit } from '../rate-limit/ip-rate-limit.guard.js';
import { toError } from '../common/logging.js';

type CheckStatus = 'up' | 'down';

export interface HealthResponse {
  status: 'ok' | 'error';
  checks: { database: CheckStatus; redis: CheckStatus };
}

/** Each check gives up after this long, so a hung dependency can't hang the health check. */
const CHECK_TIMEOUT_MS = 2_000;

/**
 * Health check used by Docker and Coolify: 200 when every dependency answers,
 * 503 otherwise, with the state of each one.
 */
@Controller('health')
// Docker and Coolify call this every 15 seconds; it must never be refused.
@SkipIpRateLimit()
export class HealthController {
  private readonly logger = new Logger(HealthController.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly redis: RedisHealthService,
  ) {}

  @Get()
  async check(): Promise<HealthResponse> {
    const [database, redis] = await Promise.all([
      this.run('Database', () => this.prisma.ping()),
      this.run('Redis', () => this.redis.ping()),
    ]);

    const response: HealthResponse = {
      status: database === 'up' && redis === 'up' ? 'ok' : 'error',
      checks: { database, redis },
    };
    if (response.status !== 'ok') {
      throw new ServiceUnavailableException(response);
    }
    return response;
  }

  /**
   * Runs one dependency check with a timeout, and logs it when it fails.
   *
   * @param name - The dependency's name, for the log (string).
   * @param check - Resolves when the dependency answers (() => Promise<void>).
   * @returns Promise<CheckStatus> - `up` when the check passed in time, `down` otherwise.
   */
  private async run(name: string, check: () => Promise<void>): Promise<CheckStatus> {
    try {
      await withTimeout(check(), CHECK_TIMEOUT_MS, `${name} health check`);
      return 'up';
    } catch (error) {
      this.logger.error(`${name} health check failed`, toError(error));
      return 'down';
    }
  }
}
