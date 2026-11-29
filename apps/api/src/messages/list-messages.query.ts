import { DEFAULT_MESSAGE_PAGE_SIZE, MAX_MESSAGE_PAGE_SIZE, MESSAGE_STATUSES } from '@neuron/core';
import type { MessageStatus } from '@neuron/db';
import { Type } from 'class-transformer';
import { IsIn, IsInt, IsOptional, IsUUID, Max, Min } from 'class-validator';

/** Query parameters of `GET /messages`. */
export class ListMessagesQuery {
  /** Only messages with this status. */
  @IsOptional()
  @IsIn(MESSAGE_STATUSES, { message: `status must be one of: ${MESSAGE_STATUSES.join(', ')}` })
  status?: MessageStatus;

  /** Only messages older than this one: the `nextCursor` of the previous page. */
  @IsOptional()
  @IsUUID('all', { message: 'before must be a message ID' })
  before?: string;

  /** How many messages per page. */
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(MAX_MESSAGE_PAGE_SIZE)
  limit: number = DEFAULT_MESSAGE_PAGE_SIZE;
}
