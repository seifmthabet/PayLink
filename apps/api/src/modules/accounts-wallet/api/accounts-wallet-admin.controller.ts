import {
  Body,
  Controller,
  Get,
  Inject,
  Param,
  Patch,
  Put,
  StandardSchemaValidationPipe,
  UsePipes,
} from '@nestjs/common';
import { CurrentUser } from '@nestjs/authentication';
import { ApiBearerAuth } from '@nestjs/swagger';
import type { AuthenticatedUser } from '../../../common/auth/authenticated-user.js';
import { Roles } from '../../../common/auth/roles.decorator.js';
import { Role } from '../../../common/auth/roles.enum.js';
import { AccountsWalletService } from '../application/accounts-wallet.service.js';
import type { TransactionLimits } from '../application/accounts-wallet.port.js';
import {
  transactionLimitsSchema,
  userIdSchema,
  type TransactionLimitsBody,
} from './accounts-wallet.schemas.js';

@ApiBearerAuth()
@Roles(Role.Admin)
@Controller('v1/admin')
@UsePipes(new StandardSchemaValidationPipe())
export class AccountsWalletAdminController {
  constructor(
    @Inject(AccountsWalletService)
    private readonly accounts: AccountsWalletService,
  ) {}

  @Patch('users/:id/verification')
  upgradeVerification(
    @Param('id', { schema: userIdSchema }) userId: string,
    @CurrentUser() actor: AuthenticatedUser,
  ) {
    return this.accounts.upgradeVerification(userId, actor.id);
  }

  @Get('transaction-limits')
  async getTransactionLimits(): Promise<{
    readonly configured: boolean;
    readonly limits: TransactionLimits | null;
  }> {
    const limits = await this.accounts.getTransactionLimits();
    return { configured: limits !== null, limits };
  }

  @Put('transaction-limits')
  setTransactionLimits(
    @Body({ schema: transactionLimitsSchema }) body: TransactionLimitsBody,
    @CurrentUser() actor: AuthenticatedUser,
  ): Promise<TransactionLimits> {
    return this.accounts.setTransactionLimits(body, actor.id);
  }
}
