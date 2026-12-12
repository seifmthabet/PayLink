import { timingSafeEqual, createHmac } from 'node:crypto';
import {
  BadRequestException,
  Body,
  Controller,
  Headers,
  HttpCode,
  Post,
  Req,
  UnauthorizedException,
  UsePipes,
  StandardSchemaValidationPipe,
} from '@nestjs/common';
import { Public } from '@nestjs/authentication';
import { ConfigService } from '@nestjs/config';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import type { RawBodyRequest } from '@nestjs/common';
import type { Request } from 'express';

import { TopUpNetCallbackService } from '../application/topupnet-callback.service.js';
import {
  topupNetCallbackSchema,
  type TopUpNetCallbackBody,
} from './topupnet-callback.schemas.js';

@ApiTags('Biller callbacks')
@Public()
@Controller('v1/callbacks/topupnet')
@UsePipes(new StandardSchemaValidationPipe())
export class TopUpNetCallbackController {
  constructor(
    private readonly callbacks: TopUpNetCallbackService,
    config: ConfigService,
  ) {
    this.secret = config.getOrThrow<string>('TOPUPNET_CALLBACK_SECRET');
  }

  private readonly secret: string;

  @ApiOperation({ summary: 'Receive a signed TopUpNet payment outcome' })
  @Post()
  @HttpCode(200)
  async receive(
    @Req() request: RawBodyRequest<Request>,
    @Headers('x-topupnet-signature') signature: string | undefined,
    @Body({ schema: topupNetCallbackSchema }) callback: TopUpNetCallbackBody,
  ): Promise<{ accepted: true; duplicate: boolean }> {
    const rawBody = request.rawBody;
    if (!rawBody) {
      throw new BadRequestException('Raw callback body is unavailable.');
    }
    if (!isValidSignature(rawBody, signature, this.secret)) {
      throw new UnauthorizedException('Invalid TopUpNet callback signature.');
    }

    const result = await this.callbacks.handle(callback);
    return {
      accepted: true,
      duplicate:
        result.disposition === 'IGNORED' && result.reason === 'DUPLICATE',
    };
  }
}

function isValidSignature(
  rawBody: Buffer,
  signature: string | undefined,
  secret: string,
): boolean {
  if (!signature || !/^sha256=[a-f0-9]{64}$/.test(signature)) return false;
  const supplied = Buffer.from(signature.slice('sha256='.length), 'hex');
  const expected = createHmac('sha256', secret).update(rawBody).digest();
  return (
    supplied.length === expected.length && timingSafeEqual(supplied, expected)
  );
}
