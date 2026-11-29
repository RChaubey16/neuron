import { isEmail } from 'class-validator';

export interface Mailbox {
  name: string | null;
  address: string;
}

const NAME_AND_ADDRESS = /^([^<>"\r\n]+?)\s*<([^<>\s]+)>$/;

/**
 * Parses a sender like `Neuron <noreply@example.com>` or `noreply@example.com`.
 * Names with quotes, angle brackets or line breaks are refused, since they
 * could be used to inject email headers.
 *
 * @param value - The sender to parse (string).
 * @returns Mailbox | null - The name (or null) and address, or null when the
 *   value isn't a valid sender.
 */
export function parseMailbox(value: string): Mailbox | null {
  const trimmed = value.trim();

  const named = NAME_AND_ADDRESS.exec(trimmed);
  if (named) {
    const [, name, address] = named;
    return name && address && isEmail(address) ? { name: name.trim(), address } : null;
  }

  return isEmail(trimmed) ? { name: null, address: trimmed } : null;
}
