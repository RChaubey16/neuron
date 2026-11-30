import { Logger } from '@nestjs/common';
import type { ConfigService } from '@nestjs/config';
import { SEND_EMAIL_JOB } from '@neuron/core';
import { type Job, UnrecoverableError } from 'bullmq';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { EnvironmentVariables } from '../config/env.validation.js';
import { describeError, type MessageSender } from './message-sender.service.js';
import { isLastAttempt, parseJobData, SendEmailProcessor } from './send-email.processor.js';

describe('parseJobData', () => {
  it('accepts a message ID that is a UUID', () => {
    const messageId = '01a21263-cdd8-77cd-85c2-ccfbbb92bbef';

    expect(parseJobData({ messageId })).toEqual({ messageId });
  });

  it('drops any extra fields', () => {
    const messageId = '01a21263-cdd8-77cd-85c2-ccfbbb92bbef';

    expect(parseJobData({ messageId, extra: true })).toEqual({ messageId });
  });

  it.each([
    ['null', null],
    ['a string', 'id'],
    ['no messageId', {}],
    ['a numeric messageId', { messageId: 1 }],
    ['a messageId that is not a UUID', { messageId: 'abc' }],
  ])('rejects %s as unrecoverable', (_label, data) => {
    expect(() => parseJobData(data)).toThrow(UnrecoverableError);
  });
});

describe('describeError', () => {
  it('includes the error name and message', () => {
    expect(describeError(new TypeError('bad'))).toBe('TypeError: bad');
  });

  it('handles values that are not errors', () => {
    expect(describeError('plain')).toBe('plain');
  });

  it('caps very long errors at 1000 characters', () => {
    const described = describeError(new Error('x'.repeat(5000)));

    expect(described).toHaveLength(1000);
    expect(described.endsWith('…')).toBe(true);
  });
});

describe('isLastAttempt', () => {
  it.each([
    [0, 5, false],
    [3, 5, false],
    [4, 5, true],
    [0, 1, true],
  ])('with %i failed attempts out of %i, returns %s', (attemptsMade, attempts, expected) => {
    expect(isLastAttempt({ attemptsMade, opts: { attempts } })).toBe(expected);
  });

  it('treats a job without an attempts option as having one try', () => {
    expect(isLastAttempt({ attemptsMade: 0, opts: {} })).toBe(true);
  });
});

describe('SendEmailProcessor.process', () => {
  const messageId = '01a21263-cdd8-77cd-85c2-ccfbbb92bbef';
  const job = { name: SEND_EMAIL_JOB, data: { messageId }, attemptsMade: 0, opts: { attempts: 5 } };

  /**
   * Builds a processor whose sender gives back `deliver`'s result.
   */
  function processorWith(deliver: MessageSender['deliver']): SendEmailProcessor {
    const sender = { deliver } as unknown as MessageSender;
    return new SendEmailProcessor(sender, {} as ConfigService<EnvironmentVariables, true>);
  }

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('logs an unexpected error with the error itself, and throws it back for a retry', async () => {
    const thrown = new Error('Connection terminated');
    const error = vi.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
    const processor = processorWith(() => Promise.reject(thrown));

    await expect(processor.process(job as Job<unknown>)).rejects.toBe(thrown);
    expect(error).toHaveBeenCalledWith(
      `Could not process the job for message ${messageId}`,
      thrown,
    );
  });

  it('logs a retryable failure with its cause, and keeps the cause on the error it throws', async () => {
    const cause = new Error('connection reset');
    const warn = vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    const processor = processorWith(() =>
      Promise.resolve({ result: 'retrying', attempt: 1, error: 'Error: connection reset', cause }),
    );

    const rejection = processor.process(job as Job<unknown>);

    await expect(rejection).rejects.toMatchObject({ message: 'Error: connection reset', cause });
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('will retry'), cause);
  });

  it('logs a final failure with its cause', async () => {
    const cause = new Error('550 No such user');
    const error = vi.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
    const processor = processorWith(() =>
      Promise.resolve({
        result: 'failed',
        attempt: 1,
        error: 'Error: 550 No such user',
        permanent: true,
        cause,
      }),
    );

    await expect(processor.process(job as Job<unknown>)).rejects.toBeInstanceOf(UnrecoverableError);
    expect(error).toHaveBeenCalledWith(expect.stringContaining('(permanent error)'), cause);
  });
});
