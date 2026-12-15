import {
  Controller,
  Get,
  Param,
  StandardSchemaValidationPipe,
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

/**
 * Customer and agent payment lookup (US-27). The route is owner-scoped: a
 * customer matches `customer_id`, an agent matches `agent_id`, and anything
 * else is reported as not found.
 */
@ApiTags('Payments')
@ApiBearerAuth()
@Roles(Role.Customer, Role.Agent)
@Controller('v1/payments')
@UsePipes(new StandardSchemaValidationPipe())
export class PaymentQueryController {
  constructor(
    private readonly payments: GetPaymentByReferenceService,
  ) {}

  @ApiOperation({
    operationId: 'getPaymentByReference',
    summary: 'Get an owned payment and its recorded history',
  })
  @Get(':reference')
  async getPayment(
    @Param('reference', { schema: paymentReferenceSchema }) reference: string,
    @CurrentUser() user: AuthenticatedUser,
  ): Promise<PaymentDetailResponse> {
    const scope: PaymentAccessScope =
      user.role === Role.Agent
        ? { role: 'agent', agentId: user.id }
        : { role: 'customer', accountId: user.id };

    return toPaymentDetail(await this.payments.execute(reference, scope), scope);
  }
}
