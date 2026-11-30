import { ConsoleLogger } from '@nestjs/common';
import { describe, expect, it, vi } from 'vitest';
import { createLogger, toError } from './logging.js';

/**
 * Logs one line through the logger and returns what it wrote to stdout.
 */
function captureLog(logger: ConsoleLogger): string {
  const write = vi.spyOn(process.stdout, 'write').mockImplementation(() => true);
  try {
    logger.log('Hello', 'Test');
    return write.mock.calls.map(([chunk]) => String(chunk)).join('');
  } finally {
    write.mockRestore();
  }
}

describe('createLogger', () => {
  it('logs one JSON object per line in production', () => {
    const output = captureLog(createLogger('production'));

    expect(output.endsWith('\n')).toBe(true);
    expect(JSON.parse(output)).toMatchObject({ level: 'log', message: 'Hello', context: 'Test' });
  });

  it.each([['development'], ['test'], [undefined]])('logs text when NODE_ENV is %s', (env) => {
    const output = captureLog(createLogger(env));

    expect(output).toContain('[Test]');
    expect(() => JSON.parse(output) as unknown).toThrow();
  });
});

describe('toError', () => {
  it('returns an Error unchanged, keeping its stack', () => {
    const error = new TypeError('bad');

    expect(toError(error)).toBe(error);
  });

  it.each([
    ['a string', 'boom', 'boom'],
    ['a number', 42, '42'],
    ['undefined', undefined, 'undefined'],
  ])('wraps %s in an Error', (_label, value, message) => {
    const error = toError(value);

    expect(error).toBeInstanceOf(Error);
    expect(error.message).toBe(message);
  });
});
