import {
  Body,
  Controller,
  Headers,
  HttpCode,
  Inject,
  Post,
  StandardSchemaValidationPipe,
  UsePipes,
} from '@nestjs/common';
import { CurrentUser } from '@nestjs/authentication';
import {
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
import { DomainValidationError } from '../../../common/errors/domain.error.js';
import { CreatePaymentService } from '../application/create-payment.service.js';
import type { PaymentCreationResult } from '../application/payment-creation.types.js';
import {
  createPaymentSchema,
  type CreatePaymentBody,
} from './payment-creation.schemas.js';

@ApiTags('Payments')
@ApiBearerAuth()
@Roles(Role.Customer)
@Controller('v1/payments')
@UsePipes(new StandardSchemaValidationPipe())
export class PaymentCreationController {
  constructor(
    @Inject(CreatePaymentService)
    private readonly payments: CreatePaymentService,
  ) {}

  @ApiOperation({
    operationId: 'createPayment',
    summary: 'Create and complete a customer payment',
    description:
      'Revalidates the selected biller/service inputs, obtains a fresh biller quote, calculates the active fee, commits a wallet hold and dispatch intent before calling the biller, then captures the hold and returns the completed payment. Only a confirmed PAID biller result completes the payment in this slice.',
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
    description: 'Idempotency key reused with a different request or in progress',
  })
  @ApiUnprocessableEntityResponse({
    description:
      'Invalid customer input fields, amount outside catalog limits, or unsupported biller capability',
  })
  @Post()
  @HttpCode(200)
  async create(
    @CurrentUser() user: AuthenticatedUser,
    @Headers('Idempotency-Key') idempotencyKey: string | undefined,
    @Body({ schema: createPaymentSchema }) body: CreatePaymentBody,
  ): Promise<PaymentCreationResult> {
    const key = idempotencyKey?.trim();
    if (!key) {
      throw new DomainValidationError(
        'An Idempotency-Key header is required.',
        'PAYMENT_IDEMPOTENCY_KEY_REQUIRED',
      );
    }
    if (key.length > 200) {
      throw new DomainValidationError(
        'The Idempotency-Key cannot exceed 200 characters.',
        'PAYMENT_IDEMPOTENCY_KEY_TOO_LONG',
      );
    }

    const result = await this.payments.createPayment(
      user.id,
      {
        billerCode: body.billerCode,
        serviceCode: body.serviceCode,
        customerInputs: body.customerInputs,
        ...(body.inquiryId === undefined ? {} : { inquiryId: body.inquiryId }),
      },
      key,
    );
    return result.body;
  }
}
