import {
  Body,
  Controller,
  Get,
  Headers,
  HttpCode,
  Inject,
  Post,
  Query,
  UsePipes,
  StandardSchemaValidationPipe,
} from '@nestjs/common';
import { CurrentUser } from '@nestjs/authentication';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';

import { Roles } from '../../../common/auth/roles.decorator.js';
import { Role } from '../../../common/auth/roles.enum.js';
import type { AuthenticatedUser } from '../../../common/auth/authenticated-user.js';
import { DomainValidationError } from '../../../common/errors/domain.error.js';
import { WalletLedgerService } from '../wallet-ledger/application/wallet-ledger.service.js';
import {
  topUpSchema,
  walletPaginationSchema,
  type TopUpBody,
  type WalletPaginationQuery,
} from './wallet.schemas.js';

@ApiTags('Wallet')
@ApiBearerAuth()
@Roles(Role.Customer, Role.Agent)
@Controller('v1/wallet')
@UsePipes(new StandardSchemaValidationPipe())
export class WalletController {
  constructor(
    @Inject(WalletLedgerService)
    private readonly walletLedger: WalletLedgerService,
  ) {}

  @ApiOperation({ summary: 'Get the authenticated wallet balance' })
  @Get()
  async getWallet(@CurrentUser() user: AuthenticatedUser) {
    const wallet = await this.walletLedger.getWallet(user.id);
    const balances = await this.walletLedger.getWalletBalances(user.id);
    return {
      id: wallet.id,
      currency: balances.currency,
      availableBalance: balances.available,
      heldBalance: balances.held,
      totalBalance: balances.total,
      updatedAt: balances.updatedAt,
    };
  }

  @ApiOperation({ summary: 'Get the authenticated wallet ledger history' })
  @Get('transactions')
  async getTransactions(
    @CurrentUser() user: AuthenticatedUser,
    @Query({ schema: walletPaginationSchema }) query: WalletPaginationQuery,
  ) {
    const page = await this.walletLedger.listHistory(
      user.id,
      query.page,
      query.limit,
    );
    return {
      data: page.items,
      pagination: {
        page: page.page,
        limit: page.limit,
        totalItems: page.totalItems,
        totalPages: page.totalPages,
      },
    };
  }

  @ApiOperation({ summary: 'Record an authorized agent cash top-up' })
  @Post('top-ups')
  @HttpCode(201)
  async topUp(
    @CurrentUser() user: AuthenticatedUser,
    @Headers('Idempotency-Key') idempotencyKey: string | undefined,
    @Body({ schema: topUpSchema }) body: TopUpBody,
  ) {
    if (body.method === 'card') {
      return this.walletLedger.rejectCardTopUp();
    }
    if (user.role !== Role.Agent) {
      throw new DomainValidationError(
        'Only an authenticated agent can submit an agent cash top-up.',
        'TOPUP_AGENT_REQUIRED',
      );
    }
    if (!body.customerId) {
      throw new DomainValidationError(
        'customerId is required for an agent cash top-up.',
        'TOPUP_CUSTOMER_REQUIRED',
      );
    }

    const key = idempotencyKey?.trim();
    if (!key) {
      throw new DomainValidationError(
        'An Idempotency-Key header is required.',
        'TOPUP_IDEMPOTENCY_KEY_REQUIRED',
      );
    }
    if (key.length > 200) {
      throw new DomainValidationError(
        'The Idempotency-Key cannot exceed 200 characters.',
        'TOPUP_IDEMPOTENCY_KEY_TOO_LONG',
      );
    }

    return this.walletLedger.topUpWithAgentCash({
      accountId: body.customerId,
      amount: body.amount,
      actorId: user.id,
      idempotencyKey: key,
      ...(body.reason ? { reason: body.reason } : {}),
    });
  }
}
