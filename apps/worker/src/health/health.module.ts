import { Module } from '@nestjs/common';
import { MessagesModule } from '../messages/messages.module.js';
import { HealthServer } from './health.server.js';

/** The internal `GET /health` server. Reads the email processor's and queue's state from MessagesModule. */
@Module({
  imports: [MessagesModule],
  providers: [HealthServer],
})
export class HealthModule {}
