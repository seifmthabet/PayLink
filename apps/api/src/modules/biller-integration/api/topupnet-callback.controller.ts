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
import {
  ApiBadRequestResponse,
  ApiBody,
  ApiConflictResponse,
  ApiHeader,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiSecurity,
  ApiTags,
  ApiUnauthorizedResponse,
  ApiUnprocessableEntityResponse,
} from '@nestjs/swagger';
import type { PaymentOutcomeReason } from '@repo/contracts';
import type { RawBodyRequest } from '@nestjs/common';
import type { Request } from 'express';

import {
  ConflictDomainError,
  DomainValidationError,
  EntityNotFoundError,
} from '../../../common/errors/domain.error.js';
import { ApplyBillerCallbackService } from '../../payments/index.js';
import {
  BILLER_CALLBACK_PROTOCOL,
  type BillerCallbackProtocol,
} from '../application/biller-callback.port.js';

export interface TopUpNetCallbackResponse {
  readonly applied: boolean;
  readonly duplicate: boolean;
  readonly reason: PaymentOutcomeReason;
}

@ApiTags('Biller callbacks')
@ApiSecurity('BillerSecret')
@Public()
@Controller('v1/callbacks/topupnet')
export class TopUpNetCallbackController {
  constructor(
    private readonly callbacks: ApplyBillerCallbackService,
    @Inject(BILLER_CALLBACK_PROTOCOL)
    private readonly protocol: BillerCallbackProtocol,
  ) {}

  @ApiOperation({
    operationId: 'topUpNetCallback',
    summary: 'Receive a signed TopUpNet payment outcome',
    description:
      'Verifies x-topupnet-signature (HMAC-SHA256 sha256=<hex> over raw JSON body), ' +
      'maps the TopUpNet payload to a canonical BillerCallbackEvent, and delegates to ' +
      'ApplyBillerCallbackService / BillerOutcomeHandler. ' +
      'Dispositions: APPLIED, IGNORED/DUPLICATE, and IGNORED/FINAL_STATE return 200; ' +
      'REJECTED/SETTLEMENT_CONFLICT or VERSION_CONFLICT return 409 (safe to retry); ' +
      'REJECTED/ILLEGAL_TRANSITION or amount mismatch return 422; unknown reference or biller returns 404.',
  })
  @ApiHeader({
    name: 'x-topupnet-signature',
    required: true,
    description:
      'HMAC-SHA256 digest of the exact raw request body formatted as sha256=<hex>.',
  })
  @ApiBody({
    required: true,
    schema: {
      type: 'object',
      required: [
        'event',
        'topup_id',
        'reference',
        'status',
        'amount',
        'timestamp',
      ],
      properties: {
        event: { type: 'string', enum: ['topup.completed'] },
        topup_id: { type: 'string', minLength: 1, maxLength: 200 },
        reference: { type: 'string', minLength: 1, maxLength: 100 },
        status: { type: 'string', enum: ['SUCCESS', 'FAILED'] },
        amount: { type: 'string', pattern: '^\\d+(?:\\.\\d{1,2})?$' },
        timestamp: { type: 'string', format: 'date-time' },
        failure_code: { type: 'string', minLength: 1, maxLength: 100 },
      },
    },
  })
  @ApiOkResponse({
    description:
      'Callback applied or safely ignored as duplicate / already in a final state.',
    schema: {
      type: 'object',
      required: ['applied', 'duplicate', 'reason'],
      properties: {
        applied: { type: 'boolean' },
        duplicate: { type: 'boolean' },
        reason: { type: 'string' },
      },
    },
  })
  @ApiBadRequestResponse({
    description: 'Missing raw request body or invalid TopUpNet payload.',
  })
  @ApiUnauthorizedResponse({
    description: 'Missing or invalid x-topupnet-signature header.',
  })
  @ApiNotFoundResponse({
    description: 'Payment reference or matching TOPUPNET biller not found.',
  })
  @ApiConflictResponse({
    description:
      'Settlement conflict or optimistic version conflict; biller may retry.',
  })
  @ApiUnprocessableEntityResponse({
    description: 'Illegal lifecycle transition or callback amount mismatch.',
  })
  @Post()
  @HttpCode(200)
  async receive(
    @Req() request: RawBodyRequest<Request>,
    @Headers('x-topupnet-signature') signature: string | undefined,
    @Body() body: unknown,
  ): Promise<TopUpNetCallbackResponse> {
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

    if (result.disposition === 'APPLIED') {
      return {
        applied: true,
        duplicate: false,
        reason: result.reason,
      };
    }

    if (result.disposition === 'IGNORED') {
      return {
        applied: false,
        duplicate: result.reason === 'DUPLICATE',
        reason: result.reason,
      };
    }

    if (
      result.reason === 'SETTLEMENT_CONFLICT' ||
      result.reason === 'VERSION_CONFLICT'
    ) {
      throw new ConflictDomainError(
        'Payment outcome conflicted with current state; retry is safe.',
        result.reason,
      );
    }

    if (result.reason === 'NOT_FOUND') {
      throw new EntityNotFoundError('Payment not found.', 'PAYMENT_NOT_FOUND');
    }

    throw new DomainValidationError(
      'Payment outcome is not valid for the current payment state.',
      result.reason,
    );
  }
}
