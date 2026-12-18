import {
  Body,
  Controller,
  Headers,
  HttpCode,
  Inject,
  Post,
  Res,
  UsePipes,
} from '@nestjs/common';
import { CurrentUser } from '@nestjs/authentication';
import type { Response } from 'express';
import {
  ApiAcceptedResponse,
  ApiBadRequestResponse,
  ApiBearerAuth,
  ApiConflictResponse,
  ApiForbiddenResponse,
  ApiHeader,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
  ApiUnauthorizedResponse,
  ApiUnprocessableEntityResponse,
} from '@nestjs/swagger';
import type { AuthenticatedUser } from '../../../common/auth/authenticated-user.js';
import { Roles } from '../../../common/auth/roles.decorator.js';
import { Role } from '../../../common/auth/roles.enum.js';
import { CreatePaymentService } from '../application/create-payment.service.js';
import type {
  PaymentCreationResult,
  PaymentRefusalErrorBody,
} from '../application/payment-creation.types.js';
import { requireIdempotencyKeyHeader } from './idempotency-header.js';
import { paymentRefusalResponseSchema } from './payment-creation.openapi.js';
import {
  createPaymentSchema,
  type CreatePaymentBody,
} from './payment-creation.schemas.js';
import { createRequestValidationPipe } from '../../../common/pipes/validation.pipe.js';

@ApiTags('Payments')
@ApiBearerAuth()
@Roles(Role.Customer)
@Controller('v1/payments')
@UsePipes(createRequestValidationPipe())
export class PaymentCreationController {
  constructor(
    @Inject(CreatePaymentService)
    private readonly payments: CreatePaymentService,
  ) {}

  @ApiOperation({
    operationId: 'createPayment',
    summary: 'Create a customer payment',
    description:
      'Revalidates the selected biller/service inputs, obtains a fresh biller quote, calculates the active fee, commits a wallet hold and dispatch intent before calling the biller, then captures the hold and returns the completed payment. A biller timeout returns 202 with status UNKNOWN and keeps the hold intact; the result is resolved later through the outcome flow.',
  })
  @ApiOkResponse({
    description: 'Payment completed',
    schema: {
      type: 'object',
      required: [
        'id',
        'reference',
        'billerCode',
        'serviceCode',
        'amount',
        'fee',
        'total',
        'currency',
        'status',
        'billerReference',
      ],
      properties: {
        id: { type: 'string', format: 'uuid' },
        reference: { type: 'string' },
        billerCode: { type: 'string' },
        serviceCode: { type: 'string' },
        amount: { type: 'string', example: '350.00' },
        fee: { type: 'string', example: '2.50' },
        total: { type: 'string', example: '352.50' },
        currency: { type: 'string', example: 'EGP' },
        status: { type: 'string', enum: ['COMPLETED'] },
        billerReference: { type: 'string' },
      },
    },
  })
  @ApiAcceptedResponse({
    description:
      'Payment processing because the biller outcome is not known yet (timeout: UNKNOWN; accepted pending: SENT_TO_BILLER)',
    schema: {
      type: 'object',
      required: [
        'id',
        'reference',
        'billerCode',
        'serviceCode',
        'amount',
        'fee',
        'total',
        'currency',
        'status',
        'billerReference',
      ],
      properties: {
        id: { type: 'string', format: 'uuid' },
        reference: { type: 'string' },
        billerCode: { type: 'string' },
        serviceCode: { type: 'string' },
        amount: { type: 'string', example: '350.00' },
        fee: { type: 'string', example: '2.50' },
        total: { type: 'string', example: '352.50' },
        currency: { type: 'string', example: 'EGP' },
        status: { type: 'string', enum: ['UNKNOWN', 'SENT_TO_BILLER'] },
        billerReference: { type: 'string', nullable: true },
      },
    },
  })
  @ApiHeader({
    name: 'Idempotency-Key',
    required: true,
    description:
      'Unique key scoped to the authenticated customer. Replaying the same semantic request returns the stored response without a second charge.',
  })
  @ApiBadRequestResponse({ description: 'Malformed payment request body' })
  @ApiUnauthorizedResponse({ description: 'Missing or invalid bearer token' })
  @ApiForbiddenResponse({
    description: 'Caller role cannot create customer payments',
  })
  @ApiNotFoundResponse({
    description:
      'Unknown/unavailable service or the biller has no bill for the supplied details',
  })
  @ApiConflictResponse({
    description:
      'Idempotency key reused with a different request or in progress',
  })
  @ApiUnprocessableEntityResponse({
    description:
      'Invalid customer input fields, amount outside catalog limits, unsupported biller capability, or a confirmed biller refusal (payment REFUNDED, hold released; code from PaymentFailureCode)',
    schema: paymentRefusalResponseSchema({ includeCommission: false }),
  })
  @Post()
  @HttpCode(200)
  async create(
    @CurrentUser() user: AuthenticatedUser,
    @Headers('Idempotency-Key') idempotencyKey: string | undefined,
    @Body({ schema: createPaymentSchema }) body: CreatePaymentBody,
    @Res({ passthrough: true }) response: Response,
  ): Promise<PaymentCreationResult | PaymentRefusalErrorBody> {
    const key = requireIdempotencyKeyHeader(idempotencyKey);

    const result = await this.payments.createPayment(
      user.id,
      {
        billerCode: body.billerCode,
        serviceCode: body.serviceCode,
        customerInputs: body.customerInputs,
        ...(body.amount === undefined ? {} : { amount: body.amount }),
        ...(body.inquiryId === undefined ? {} : { inquiryId: body.inquiryId }),
      },
      key,
    );
    response.status(result.status);
    if (result.replayed) {
      response.setHeader('Idempotency-Replayed', 'true');
    }
    return result.body;
  }
}
