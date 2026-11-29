/**
 * A provider's failure to deliver a message, saying whether trying again could
 * help. Providers throw this (or a subclass) for errors they understand.
 */
export class DeliveryError extends Error {
  override readonly name: string = 'DeliveryError';

  constructor(
    message: string,
    /** True when retrying the same email can't succeed, e.g. an invalid address. */
    readonly permanent: boolean,
    options?: ErrorOptions,
  ) {
    super(message, options);
  }
}

/**
 * Checks whether a delivery failure is permanent, so the message fails at once
 * instead of being retried. Errors that aren't DeliveryErrors (a network error
 * the provider didn't wrap, a bug) are treated as temporary: retries are
 * limited, so the worst case is a few wasted attempts.
 *
 * @param error - What the provider threw (unknown).
 * @returns boolean - True only for a DeliveryError marked permanent.
 */
export function isPermanentFailure(error: unknown): boolean {
  return error instanceof DeliveryError && error.permanent;
}

/**
 * Reads a readable message from any thrown value. Some errors have an empty
 * message: Node reports a refused connection to a host with several addresses
 * (e.g. `localhost` as ::1 and 127.0.0.1) as an AggregateError whose reasons
 * are only in `errors`. Those reasons are joined, and an error code is used
 * when there's nothing else.
 *
 * @param error - The thrown value (unknown).
 * @returns string - The message, never empty.
 */
export function errorMessage(error: unknown): string {
  if (error instanceof AggregateError && error.errors.length > 0) {
    return error.errors.map(errorMessage).join('; ');
  }
  if (error instanceof Error) {
    if (error.message) return error.message;
    const code = (error as { code?: unknown }).code;
    return typeof code === 'string' ? code : error.name;
  }
  const text = String(error);
  return text || 'Unknown error';
}
