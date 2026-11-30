import { Logger } from '@nestjs/common';
import { PURGE_IDEMPOTENCY_KEYS_JOB } from '@neuron/core';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  MaintenanceProcessor,
  PURGE_IDEMPOTENCY_KEYS_SCHEDULER,
  PURGE_INTERVAL_MS,
} from '../src/maintenance/maintenance.processor.js';
import {
  createMessage,
  createTestWorker,
  resetState,
  type TestWorker,
  waitForJob,
} from './support/test-worker.js';

const HOUR_MS = 60 * 60 * 1000;

/** The Idempotency-Key cleanup, against the test Postgres and Redis. Needs `pnpm infra:up`. */
describe('Idempotency-Key cleanup (e2e)', () => {
  let t: TestWorker;
  let processor: MaintenanceProcessor;

  beforeAll(async () => {
    t = await createTestWorker();
    processor = t.module.get(MaintenanceProcessor);
  });

  beforeEach(async () => {
    await resetState(t);
    vi.spyOn(console, 'log').mockImplementation(() => undefined);
  });

  afterAll(async () => {
    await t.module.close();
  });

  /** A key for a new message, expiring this long from now (negative: already expired). */
  async function createKey(key: string, expiresInMs: number): Promise<void> {
    const message = await createMessage(t.prisma);
    await t.prisma.idempotencyKey.create({
      data: {
        apiKeyId: message.apiKeyId,
        key,
        requestHash: '0'.repeat(64),
        messageId: message.id,
        expiresAt: new Date(Date.now() + expiresInMs),
      },
    });
  }

  async function remainingKeys(): Promise<string[]> {
    const rows = await t.prisma.idempotencyKey.findMany({ select: { key: true } });
    return rows.map((row) => row.key).sort();
  }

  it('deletes expired keys and keeps the others', async () => {
    await createKey('expired-long-ago', -25 * HOUR_MS);
    await createKey('just-expired', -1_000);
    await createKey('still-valid', HOUR_MS);

    const result = await processor.purgeExpiredIdempotencyKeys();

    expect(result).toEqual({ deleted: 2 });
    expect(await remainingKeys()).toEqual(['still-valid']);
  });

  it('keeps the messages the deleted keys pointed to', async () => {
    await createKey('expired', -1_000);

    await processor.purgeExpiredIdempotencyKeys();

    expect(await t.prisma.message.count()).toBe(1);
  });

  it('deletes nothing when no key has expired', async () => {
    await createKey('still-valid', HOUR_MS);

    expect(await processor.purgeExpiredIdempotencyKeys()).toEqual({ deleted: 0 });
    expect(await remainingKeys()).toEqual(['still-valid']);
  });

  it('runs as a job on the maintenance queue', async () => {
    await createKey('expired', -1_000);
    await createKey('still-valid', HOUR_MS);

    const job = await t.maintenanceQueue.add(PURGE_IDEMPOTENCY_KEYS_JOB, {});

    expect(await waitForJob(t.maintenanceQueue, job.id!)).toBe('completed');
    expect((await t.maintenanceQueue.getJob(job.id!))?.returnvalue).toEqual({ deleted: 1 });
    expect(await remainingKeys()).toEqual(['still-valid']);
  });

  it('fails a job with an unknown name without retrying it', async () => {
    const job = await t.maintenanceQueue.add('something-else', {}, { attempts: 3 });

    expect(await waitForJob(t.maintenanceQueue, job.id!)).toBe('failed');
    const failed = await t.maintenanceQueue.getJob(job.id!);
    expect(failed?.failedReason).toBe('Unknown job name: something-else');
    expect(failed?.attemptsMade).toBe(1);
  });

  it('logs, without failing startup, when the schedule cannot be saved', async () => {
    vi.spyOn(t.maintenanceQueue, 'upsertJobScheduler').mockRejectedValueOnce(
      new Error('Connection is closed.'),
    );
    const error = vi.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);

    expect(() => processor.onApplicationBootstrap()).not.toThrow();
    await vi.waitFor(() => {
      expect(error).toHaveBeenCalledWith(
        'Could not schedule the Idempotency-Key cleanup',
        expect.objectContaining({ message: 'Connection is closed.' }),
      );
    });
    error.mockRestore();
  });

  it('schedules the cleanup every hour, once however many workers schedule it', async () => {
    await processor.scheduleCleanup();
    await processor.scheduleCleanup();

    const schedulers = await t.maintenanceQueue.getJobSchedulers();
    expect(schedulers).toHaveLength(1);
    expect(schedulers[0]).toMatchObject({
      key: PURGE_IDEMPOTENCY_KEYS_SCHEDULER,
      name: PURGE_IDEMPOTENCY_KEYS_JOB,
      every: PURGE_INTERVAL_MS,
    });
  });
});
