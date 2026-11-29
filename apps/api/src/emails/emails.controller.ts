import {
  BadRequestException,
  Body,
  Controller,
  Get,
  Headers,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Post,
  Res,
  UseGuards,
} from '@nestjs/common';
import type { ApiKey } from '@neuron/db';
import type { Response } from 'express';
import { ApiKeyGuard } from '../api-keys/api-key.guard.js';
import { CurrentApiKey } from '../api-keys/current-api-key.decorator.js';
import type { EmailStatusResponse, SendEmailResponse } from './emails.service.js';
import { EmailsService } from './emails.service.js';
import {
  IDEMPOTENCY_KEY_HEADER,
  IDEMPOTENT_REPLAYED_HEADER,
  parseIdempotencyKey,
} from './idempotency.js';
import { SendEmailDto } from './send-email.dto.js';

const INVALID_ID = 'Message ID must be a UUID';

@Controller('v1/emails')
@UseGuards(ApiKeyGuard)
export class EmailsController {
  constructor(private readonly emails: EmailsService) {}

  /**
   * Accepts an email for sending. 202: it's queued, not sent yet.
   * With an `Idempotency-Key` header, a retry of the same request returns the
   * first response again, marked with `Idempotent-Replayed: true`.
   */
  @Post()
  @HttpCode(202)
  async send(
    @CurrentApiKey() apiKey: ApiKey,
    @Body() body: SendEmailDto,
    @Headers(IDEMPOTENCY_KEY_HEADER) idempotencyKeyHeader: string | undefined,
    @Res({ passthrough: true }) res: Response,
  ): Promise<SendEmailResponse> {
    const idempotencyKey = parseIdempotencyKey(idempotencyKeyHeader);
    const { response, replayed } = await this.emails.send(apiKey, body, idempotencyKey);
    if (replayed) {
      res.setHeader(IDEMPOTENT_REPLAYED_HEADER, 'true');
    }
    return response;
  }

  /** The message's delivery status. 404 for an unknown ID or another user's message. */
  @Get(':id')
  getStatus(
    @CurrentApiKey() apiKey: ApiKey,
    @Param('id', new ParseUUIDPipe({ exceptionFactory: () => new BadRequestException(INVALID_ID) }))
    id: string,
  ): Promise<EmailStatusResponse> {
    return this.emails.getStatus(apiKey, id);
  }
}
