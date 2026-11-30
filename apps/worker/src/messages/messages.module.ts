import { BullModule } from '@nestjs/bullmq';
import { Module } from '@nestjs/common';
import { EMAIL_QUEUE } from '@neuron/core';
import { EmailModule } from '../email/email.module.js';
import { MessageSender } from './message-sender.service.js';
import { SendEmailProcessor } from './send-email.processor.js';

/**
 * Sending: takes jobs from the email queue and delivers each message through
 * its channel. Exports the processor and the email queue for the health check.
 */
@Module({
  imports: [BullModule.registerQueue({ name: EMAIL_QUEUE }), EmailModule],
  providers: [MessageSender, SendEmailProcessor],
  exports: [BullModule, SendEmailProcessor],
})
export class MessagesModule {}
