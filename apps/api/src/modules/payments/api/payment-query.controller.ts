import {
  Controller,
  Get,
  Param,
  Query,
  UsePipes,
} from '@nestjs/common';
import { CurrentUser } from '@nestjs/authentication';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import type { AuthenticatedUser } from '../../../common/auth/authenticated-user.js';
import { Roles } from '../../../common/auth/roles.decorator.js';
import { Role } from '../../../common/auth/roles.enum.js';
import { GetPaymentByReferenceService } from '../application/get-payment-by-reference.service.js';
import { ListPaymentsService } from '../application/list-payments.service.js';
import type { PaymentAccessScope } from '../application/payment-query.port.js';
import {
  toPaymentDetail,
  toPaymentListPage,
  type PaymentDetailResponse,
  type PaymentListPageResponse,
} from './payment-query.mapper.js';
import {
  listPaymentsQuerySchema,
  paymentReferenceSchema,
  type ListPaymentsQuery,
} from './payment-query.schemas.js';
import { createRequestValidationPipe } from '../../../common/pipes/validation.pipe.js';

/**
 * Customer and agent payment lookup (US-27). The route is owner-scoped: a
 * customer matches `customer_id`, an agent matches `agent_id`, and anything
 * else is reported as not found.
 */
@ApiTags('Payments')
@ApiBearerAuth()
@Roles(Role.Customer, Role.Agent)
@Controller('v1/payments')
@UsePipes(createRequestValidationPipe())
export class PaymentQueryController {
  constructor(
    private readonly payments: GetPaymentByReferenceService,
    private readonly listPayments: ListPaymentsService,
  ) {}

  @ApiOperation({
    operationId: 'getPayments',
    summary: 'List my payments',
  })
  @Get()
  async list(
    @Query({ schema: listPaymentsQuerySchema }) query: ListPaymentsQuery,
    @CurrentUser() user: AuthenticatedUser,
  ): Promise<PaymentListPageResponse> {
    const scope = scopeFor(user);
    return toPaymentListPage(
      await this.listPayments.execute(query, scope),
      scope,
    );
  }

  @ApiOperation({
    operationId: 'getPaymentByReference',
    summary: 'Get an owned payment and its recorded history',
  })
  @Get(':reference')
  async getPayment(
    @Param('reference', { schema: paymentReferenceSchema }) reference: string,
    @CurrentUser() user: AuthenticatedUser,
  ): Promise<PaymentDetailResponse> {
    const scope = scopeFor(user);

    return toPaymentDetail(await this.payments.execute(reference, scope), scope);
  }
}

function scopeFor(user: AuthenticatedUser): PaymentAccessScope {
  return user.role === Role.Agent
    ? { role: 'agent', agentId: user.id }
    : { role: 'customer', accountId: user.id };
}
