import type { MessageStatus } from '@neuron/core';
import { STATUS_LABELS } from '@/lib/format';

/**
 * A message's status as a coloured label.
 *
 * @param params - The status ({ status: MessageStatus }).
 * @returns JSX.Element - The badge.
 */
export function StatusBadge({ status }: { status: MessageStatus }) {
  return <span className={`badge badge-${status}`}>{STATUS_LABELS[status]}</span>;
}
