import {
  Controller,
  Get,
  Param,
  UsePipes,
} from '@nestjs/common';
import { CurrentUser } from '@nestjs/authentication';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import type { AuthenticatedUser } from '../../../common/auth/authenticated-user.js';
import { Roles } from '../../../common/auth/roles.decorator.js';
import { Role } from '../../../common/auth/roles.enum.js';
import { GetPaymentByReferenceService } from '../application/get-payment-by-reference.service.js';
import type { PaymentAccessScope } from '../application/payment-query.port.js';
import { toPaymentDetail, type PaymentDetailResponse } from './payment-query.mapper.js';
import { paymentReferenceSchema } from './payment-query.schemas.js';
import { createRequestValidationPipe } from '../../../common/pipes/validation.pipe.js';

/**
 * Support payment lookup (FR-20): the only cross-customer read. It takes the
 * same use case as the customer route with an unscoped `support` scope, so
 * nested history, ledger and event records are all visible.
 */
@ApiTags('Support')
@ApiBearerAuth()
@Roles(Role.Support)
@Controller('v1/support/payments')
@UsePipes(createRequestValidationPipe())
export class SupportPaymentQueryController {
  constructor(
    private readonly payments: GetPaymentByReferenceService,
  ) {}

  @ApiOperation({
    operationId: 'getSupportPaymentByReference',
    summary: 'Get any payment by reference with its recorded history',
  })
  @Get(':reference')
  async getPayment(
    @Param('reference', { schema: paymentReferenceSchema }) reference: string,
    @CurrentUser() _user: AuthenticatedUser,
  ): Promise<PaymentDetailResponse> {
    const scope: PaymentAccessScope = { role: 'support' };

    return toPaymentDetail(await this.payments.execute(reference, scope), scope);
  }
}
