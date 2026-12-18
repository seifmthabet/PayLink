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
import { CreateAgentPaymentService } from '../application/create-agent-payment.service.js';
import type {
  AgentPaymentCreationResult,
  AgentPaymentErrorBody,
} from '../application/payment-creation.types.js';
import { requireIdempotencyKeyHeader } from './idempotency-header.js';
import { paymentRefusalResponseSchema } from './payment-creation.openapi.js';
import {
  createAgentPaymentSchema,
  type CreateAgentPaymentBody,
} from './payment-creation.schemas.js';
import { createRequestValidationPipe } from '../../../common/pipes/validation.pipe.js';

@ApiTags('Payments')
@ApiBearerAuth()
@Roles(Role.Agent)
@Controller('v1/agent/payments')
@UsePipes(createRequestValidationPipe())
export class AgentPaymentCreationController {
  constructor(
    @Inject(CreateAgentPaymentService)
    private readonly agentPayments: CreateAgentPaymentService,
  ) {}

  @ApiOperation({
    operationId: 'createAgentPayment',
    summary: 'Pay a bill on behalf of a pre-associated customer',
    description:
      'Authorizes an active agent against an active pre-associated customer, validates the agent owns an AGENT wallet, enforces singlePaymentLimit and dailyLimit on the paying agent account, holds funds from the agent wallet, calls the biller after commit, and credits agent commission only when the payment completes.',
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
        'commission',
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
        commission: { type: 'string', example: '1.00' },
        total: { type: 'string', example: '352.50' },
        currency: { type: 'string', example: 'EGP' },
        status: { type: 'string', enum: ['COMPLETED'] },
        billerReference: { type: 'string' },
      },
    },
  })
  @ApiAcceptedResponse({
    description:
      'Payment processing because the biller outcome is not known yet (no commission posted)',
    schema: {
      type: 'object',
      required: [
        'id',
        'reference',
        'billerCode',
        'serviceCode',
        'amount',
        'fee',
        'commission',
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
        commission: { type: 'string', example: '0.00' },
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
      'Unique key scoped to the authenticated agent. Replaying the same semantic request returns the stored response without a second charge or commission.',
  })
  @ApiBadRequestResponse({ description: 'Malformed agent payment request body' })
  @ApiUnauthorizedResponse({ description: 'Missing or invalid bearer token' })
  @ApiForbiddenResponse({
    description: 'Caller role cannot create agent payments or account is blocked',
  })
  @ApiNotFoundResponse({
    description:
      'Customer not found or not associated, missing agent wallet, unknown/unavailable service, or bill not found',
  })
  @ApiConflictResponse({
    description:
      'Inactive customer, idempotency conflict, or paying-account daily limit exceeded',
  })
  @ApiUnprocessableEntityResponse({
    description:
      'Non-AGENT wallet, single-payment limit exceeded, invalid inputs, amount outside catalog limits, insufficient funds, or a confirmed biller refusal (payment REFUNDED, hold released; code from PaymentFailureCode)',
    schema: paymentRefusalResponseSchema({ includeCommission: true }),
  })
  @Post()
  @HttpCode(200)
  async create(
    @CurrentUser() user: AuthenticatedUser,
    @Headers('Idempotency-Key') idempotencyKey: string | undefined,
    @Body({ schema: createAgentPaymentSchema }) body: CreateAgentPaymentBody,
    @Res({ passthrough: true }) response: Response,
  ): Promise<AgentPaymentCreationResult | AgentPaymentErrorBody> {
    const key = requireIdempotencyKeyHeader(idempotencyKey);

    const result = await this.agentPayments.createPayment(
      user.id,
      {
        customerId: body.customerId,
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
