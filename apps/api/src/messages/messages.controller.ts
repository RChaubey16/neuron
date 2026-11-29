import { Controller, Get, Param, ParseUUIDPipe, Query, UseGuards } from '@nestjs/common';
import type { MessageDetail, MessagePage } from '@neuron/core';
import type { User } from '@neuron/db';
import { CurrentUser } from '../auth/current-user.decorator.js';
import { SessionGuard } from '../auth/session.guard.js';
import { ListMessagesQuery } from './list-messages.query.js';
import { MessagesService } from './messages.service.js';

/** The message log, for the signed-in dashboard user. */
@Controller('messages')
@UseGuards(SessionGuard)
export class MessagesController {
  constructor(private readonly messages: MessagesService) {}

  /** The user's messages, newest first. `?status=` filters, `?before=` pages. */
  @Get()
  list(@CurrentUser() user: User, @Query() query: ListMessagesQuery): Promise<MessagePage<Date>> {
    return this.messages.list(user.id, query);
  }

  /** One message, with its content and timeline. */
  @Get(':id')
  get(
    @CurrentUser() user: User,
    @Param('id', ParseUUIDPipe) id: string,
  ): Promise<MessageDetail<Date>> {
    return this.messages.get(user.id, id);
  }
}
