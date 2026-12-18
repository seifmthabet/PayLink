import {
  Body,
  Controller,
  HttpCode,
  Inject,
  Post,
  UsePipes,
} from '@nestjs/common';
import { CurrentUser } from '@nestjs/authentication';
import {
  ApiBadRequestResponse,
  ApiBearerAuth,
  ApiForbiddenResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiResponse,
  ApiTags,
  ApiUnauthorizedResponse,
  ApiUnprocessableEntityResponse,
} from '@nestjs/swagger';
import type { AuthenticatedUser } from '../../../common/auth/authenticated-user.js';
import { Roles } from '../../../common/auth/roles.decorator.js';
import { Role } from '../../../common/auth/roles.enum.js';
import { BillInquiryService } from '../application/bill-inquiry.service.js';
import type { BillInquiryResultView } from '../application/bill-inquiry.types.js';
import { billInquirySchema, type BillInquiryBody } from './bill-inquiry.schemas.js';
import { createRequestValidationPipe } from '../../../common/pipes/validation.pipe.js';

@ApiTags('Payments')
@ApiBearerAuth()
@Roles(Role.Customer, Role.Agent)
@Controller('v1/payments/inquiries')
@UsePipes(createRequestValidationPipe())
export class BillInquiryController {
  constructor(
    @Inject(BillInquiryService)
    private readonly inquiries: BillInquiryService,
  ) {}

  @ApiOperation({
    operationId: 'createPaymentInquiry',
    summary: 'Inquire about a bill',
    description:
      'Validates the selected biller/service inputs, asks the biller adapter for the current bill amount, calculates the active service fee, and returns amount, fee and total. The inquiry is stateless: no payment, wallet, ledger or outbox state is created. Successful quotes expire within 30 seconds and customer inputs are never logged or returned.',
  })
  @ApiOkResponse({
    description: 'Inquiry result and calculated fees',
    schema: {
      type: 'object',
      required: [
        'inquiryId',
        'billerCode',
        'serviceCode',
        'amountMode',
        'billAmount',
        'serviceFee',
        'totalAmount',
        'currency',
        'status',
        'expiresAt',
      ],
      properties: {
        inquiryId: { type: 'string', format: 'uuid' },
        billerCode: { type: 'string' },
        serviceCode: { type: 'string' },
        billerReference: { type: 'string' },
        amountMode: { type: 'string', enum: ['fixed', 'open'] },
        billAmount: { type: 'string', example: '450.00' },
        serviceFee: { type: 'string', example: '2.50' },
        totalAmount: { type: 'string', example: '452.50' },
        currency: { type: 'string', example: 'EGP' },
        status: { type: 'string', enum: ['success'] },
        expiresAt: { type: 'string', format: 'date-time' },
      },
    },
  })
  @ApiBadRequestResponse({
    description: 'Malformed inquiry request body',
  })
  @ApiUnauthorizedResponse({
    description: 'Missing or invalid bearer token',
  })
  @ApiForbiddenResponse({
    description: 'Caller role cannot run bill inquiries',
  })
  @ApiNotFoundResponse({
    description:
      'The biller or service is unknown/unavailable, or the biller has no bill for the supplied details',
  })
  @ApiUnprocessableEntityResponse({
    description:
      'Invalid customer input fields or the biller does not support live bill inquiry',
  })
  @ApiResponse({
    status: 429,
    description: 'Too many inquiry requests from this actor; retry later',
  })
  @ApiResponse({
    status: 502,
    description: 'Biller is temporarily unavailable or misconfigured',
  })
  @Post()
  @HttpCode(200)
  inquire(
    @Body({ schema: billInquirySchema }) body: BillInquiryBody,
    @CurrentUser() user: AuthenticatedUser,
  ): Promise<BillInquiryResultView> {
    return this.inquiries.inquire(body, user.id);
  }
}
