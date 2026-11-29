import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import type { MessageDetail, MessagePage } from '@neuron/core';
import type { Prisma } from '@neuron/db';
import { PrismaService } from '../prisma/prisma.service.js';
import type { ListMessagesQuery } from './list-messages.query.js';

/** The columns of one row of the log. */
const SUMMARY_SELECT = {
  id: true,
  to: true,
  subject: true,
  status: true,
  templateId: true,
  attempts: true,
  createdAt: true,
  sentAt: true,
  apiKey: { select: { id: true, name: true, prefix: true } },
} as const satisfies Prisma.MessageSelect;

/** The message log for the dashboard: a user's messages, their content and timeline. */
@Injectable()
export class MessagesService {
  constructor(private readonly prisma: PrismaService) {}

  /**
   * Lists the user's messages, newest first, a page at a time. Pages are cut
   * by position (keyset pagination), so new messages arriving between requests
   * don't shift or repeat rows.
   *
   * @param userId - ID of the signed-in user (string).
   * @param query - The status filter, page size and cursor (ListMessagesQuery).
   * @returns Promise<MessagePage<Date>> - The page, and the cursor for the next one.
   * @throws BadRequestException - When `before` isn't one of the user's messages.
   */
  async list(userId: string, query: ListMessagesQuery): Promise<MessagePage<Date>> {
    const where: Prisma.MessageWhereInput = { userId };
    if (query.status) where.status = query.status;

    if (query.before) {
      const cursor = await this.prisma.message.findFirst({
        where: { id: query.before, userId },
        select: { id: true, createdAt: true },
      });
      if (!cursor) {
        throw new BadRequestException('before must be the ID of one of your messages');
      }
      // Older than the cursor; IDs are UUIDv7, so they order messages created in the same millisecond.
      where.OR = [
        { createdAt: { lt: cursor.createdAt } },
        { createdAt: cursor.createdAt, id: { lt: cursor.id } },
      ];
    }

    const rows = await this.prisma.message.findMany({
      where,
      select: SUMMARY_SELECT,
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      // One extra row says whether there's another page.
      take: query.limit + 1,
    });
    const messages = rows.slice(0, query.limit);
    return {
      messages,
      nextCursor: rows.length > query.limit ? (messages.at(-1)?.id ?? null) : null,
    };
  }

  /**
   * Finds one of the user's messages, with its HTML, text and timeline.
   *
   * @param userId - ID of the signed-in user (string).
   * @param id - The message ID (string).
   * @returns Promise<MessageDetail<Date>> - The message.
   * @throws NotFoundException - When the message doesn't exist or belongs to someone else.
   */
  async get(userId: string, id: string): Promise<MessageDetail<Date>> {
    const message = await this.prisma.message.findFirst({
      where: { id, userId },
      select: {
        ...SUMMARY_SELECT,
        from: true,
        providerMessageId: true,
        lastError: true,
        html: true,
        text: true,
        events: {
          select: { type: true, attempt: true, error: true, createdAt: true },
          orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
        },
      },
    });
    if (!message) {
      throw new NotFoundException('Message not found');
    }
    return message;
  }
}
