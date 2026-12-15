import {
  BadRequestException,
  Body,
  Controller,
  Headers,
  HttpCode,
  Inject,
  Post,
  Req,
} from '@nestjs/common';
import { Public } from '@nestjs/authentication';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import type { RawBodyRequest } from '@nestjs/common';
import type { Request } from 'express';

import { DomainValidationError } from '../../../common/errors/domain.error.js';
import { ApplyBillerCallbackService } from '../../payments/index.js';
import {
  BILLER_CALLBACK_PROTOCOL,
  type BillerCallbackProtocol,
} from '../application/biller-callback.port.js';

@ApiTags('Biller callbacks')
@Public()
@Controller('v1/callbacks/topupnet')
export class TopUpNetCallbackController {
  constructor(
    private readonly callbacks: ApplyBillerCallbackService,
    @Inject(BILLER_CALLBACK_PROTOCOL)
    private readonly protocol: BillerCallbackProtocol,
  ) {}

  @ApiOperation({ summary: 'Receive a signed TopUpNet payment outcome' })
  @Post()
  @HttpCode(200)
  async receive(
    @Req() request: RawBodyRequest<Request>,
    @Headers('x-topupnet-signature') signature: string | undefined,
    @Body() body: unknown,
  ): Promise<{ accepted: true; duplicate: boolean }> {
    const rawBody = request.rawBody;
    if (!rawBody) {
      throw new BadRequestException('Raw callback body is unavailable.');
    }

    let event;
    try {
      event = this.protocol.parse(rawBody, signature, body);
    } catch (error) {
      if (error instanceof DomainValidationError) {
        throw new BadRequestException(error.message);
      }
      throw error;
    }

    const result = await this.callbacks.apply(event);
    return {
      accepted: true,
      duplicate:
        result.disposition === 'IGNORED' && result.reason === 'DUPLICATE',
    };
  }
}
