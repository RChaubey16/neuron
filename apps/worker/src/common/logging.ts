import { ConsoleLogger } from '@nestjs/common';

/**
 * Creates the app's logger: one JSON object per line in production, so the
 * logs can be searched and filtered by field, and Nest's coloured text
 * everywhere else, which is easier to read in a terminal.
 *
 * It's chosen from NODE_ENV before the config is validated, so errors during
 * startup (an invalid environment, say) are logged in the same format.
 *
 * @param nodeEnv - The raw NODE_ENV value (string, optional).
 * @returns ConsoleLogger - A JSON logger when NODE_ENV is `production`, a text logger otherwise.
 */
export function createLogger(nodeEnv: string | undefined): ConsoleLogger {
  return new ConsoleLogger({ json: nodeEnv === 'production' });
}

/**
 * Turns a caught value into an Error to pass to `logger.error(message, error)`,
 * which logs its stack, and in JSON mode its code and cause too. A value that
 * isn't an Error is wrapped, because Nest would read a plain string in that
 * position as the log's context instead.
 *
 * @param value - What was caught (unknown).
 * @returns Error - The value itself when it's an Error, otherwise an Error with its text.
 */
export function toError(value: unknown): Error {
  return value instanceof Error ? value : new Error(String(value));
}
