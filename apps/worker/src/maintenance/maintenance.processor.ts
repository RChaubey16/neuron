import { InjectQueue, Processor, WorkerHost } from '@nestjs/bullmq';
import type { OnApplicationBootstrap } from '@nestjs/common';
import { Logger } from '@nestjs/common';
import { MAINTENANCE_QUEUE, PURGE_IDEMPOTENCY_KEYS_JOB } from '@neuron/core';
import { type Job, Queue, UnrecoverableError } from 'bullmq';
import { PrismaService } from '../prisma/prisma.service.js';
import { toError } from '../common/logging.js';

/** ID of the BullMQ job scheduler that runs the cleanup. */
export const PURGE_IDEMPOTENCY_KEYS_SCHEDULER = 'purge-idempotency-keys-hourly';

/** How often expired Idempotency-Key records are deleted. */
export const PURGE_INTERVAL_MS = 60 * 60 * 1000;

export interface PurgeResult {
  deleted: number;
}

/**
 * Runs the worker's housekeeping jobs. For now that's one: deleting
 * `Idempotency-Key` records whose 24 hours are up. The API already ignores
 * expired keys, so this only keeps the table small; a late run changes nothing.
 *
 * The schedule lives in Redis, so with several workers each run happens once.
 * The first run is as soon as the schedule is created, then every hour.
 */
@Processor(MAINTENANCE_QUEUE)
export class MaintenanceProcessor extends WorkerHost implements OnApplicationBootstrap {
  private readonly logger = new Logger(MaintenanceProcessor.name);

  constructor(
    private readonly prisma: PrismaService,
    @InjectQueue(MAINTENANCE_QUEUE) private readonly queue: Queue,
  ) {
    super();
  }

  /**
   * Schedules the cleanup when the worker starts. Not awaited: if Redis is down,
   * startup (and the health check) shouldn't wait for it. The worker's Redis
   * connection retries until the schedule is saved.
   *
   * @returns void - The schedule is saved in the background.
   */
  onApplicationBootstrap(): void {
    this.scheduleCleanup().catch((error: unknown) => {
      this.logger.error('Could not schedule the Idempotency-Key cleanup', toError(error));
    });
  }

  /**
   * Creates the hourly cleanup schedule, or updates it if it exists. Safe to
   * call from every worker.
   *
   * @returns Promise<void> - Resolves once the schedule is saved in Redis.
   */
  async scheduleCleanup(): Promise<void> {
    await this.queue.upsertJobScheduler(
      PURGE_IDEMPOTENCY_KEYS_SCHEDULER,
      { every: PURGE_INTERVAL_MS },
      {
        name: PURGE_IDEMPOTENCY_KEYS_JOB,
        opts: { removeOnComplete: { count: 24 }, removeOnFail: { count: 100 } },
      },
    );
  }

  /**
   * Runs a maintenance job, and logs how many keys it deleted.
   *
   * @param job - The BullMQ job (Job<unknown>).
   * @returns Promise<PurgeResult> - How many keys were deleted, stored on the completed job.
   * @throws UnrecoverableError - When the job's name is unknown.
   */
  async process(job: Job<unknown>): Promise<PurgeResult> {
    if (job.name !== PURGE_IDEMPOTENCY_KEYS_JOB) {
      throw new UnrecoverableError(`Unknown job name: ${job.name}`);
    }
    const result = await this.purgeExpiredIdempotencyKeys();
    if (result.deleted > 0) {
      this.logger.log(`Deleted ${result.deleted} expired Idempotency-Key records`);
    }
    return result;
  }

  /**
   * Deletes every Idempotency-Key record that has expired.
   *
   * @param now - The time to compare expiry against (Date, defaults to now).
   * @returns Promise<PurgeResult> - How many records were deleted.
   */
  async purgeExpiredIdempotencyKeys(now = new Date()): Promise<PurgeResult> {
    const { count } = await this.prisma.idempotencyKey.deleteMany({
      where: { expiresAt: { lte: now } },
    });
    return { deleted: count };
  }
}
