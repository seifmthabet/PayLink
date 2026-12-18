import {
  Body,
  Controller,
  Get,
  Inject,
  Param,
  Post,
  Put,
  UsePipes,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { CurrentUser } from '@nestjs/authentication';

import type { AuthenticatedUser } from '../../../common/auth/authenticated-user.js';
import { Roles } from '../../../common/auth/roles.decorator.js';
import { Role } from '../../../common/auth/roles.enum.js';
import type { FeePolicyConfiguration } from '../domain/fee-strategy-resolver.js';
import { FeesAdminService } from '../application/fees-admin.service.js';
import {
  createPromotionSchema,
  feeIdSchema,
  updateFeeRuleSchema,
  type CreatePromotionBody,
  type UpdateFeeRuleBody,
} from './fees.schemas.js';
import { createRequestValidationPipe } from '../../../common/pipes/validation.pipe.js';

@ApiTags('Admin', 'Fees')
@ApiBearerAuth()
@Roles(Role.Admin)
@Controller('v1/admin')
@UsePipes(createRequestValidationPipe())
export class FeesAdminController {
  constructor(
    @Inject(FeesAdminService)
    private readonly fees: FeesAdminService,
  ) {}

  @ApiOperation({
    operationId: 'listFeeRules',
    summary: 'List fee policies',
  })
  @Get('fee-rules')
  listFeeRules() {
    return this.fees.listPolicies();
  }

  @ApiOperation({
    operationId: 'updateFeeRule',
    summary: 'Update a fee policy',
  })
  @Put('fee-rules/:id')
  updateFeeRule(
    @Param('id', { schema: feeIdSchema }) id: string,
    @Body({ schema: updateFeeRuleSchema }) body: UpdateFeeRuleBody,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    const policy = toPolicyConfiguration(body);
    return this.fees.updatePolicy(id, policy, user.id);
  }

  @ApiOperation({
    operationId: 'createPromotion',
    summary: 'Create a fee promotion for a biller',
  })
  @Post('promotions')
  createPromotion(
    @Body({ schema: createPromotionSchema }) body: CreatePromotionBody,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.fees.createPromotion(
      body.billerCode,
      new Date(body.startsAt),
      new Date(body.endsAt),
      body.isActive,
      user.id,
    );
  }
}

function toPolicyConfiguration(
  body: UpdateFeeRuleBody,
): FeePolicyConfiguration {
  if (body.type === 'fixed') {
    return { type: 'FIXED', config: { fee: body.fixedAmount } };
  }
  if (body.type === 'percentage') {
    return {
      type: 'PERCENTAGE',
      config: {
        percentage: body.percentage,
        minimumFee: body.minimumFee,
      },
    };
  }
  return { type: 'TIERED', config: { tiers: body.tiers } };
}
