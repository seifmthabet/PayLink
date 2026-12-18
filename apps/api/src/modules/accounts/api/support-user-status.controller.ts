import {
  Body,
  Controller,
  HttpCode,
  Param,
  Post,
  UsePipes,
} from '@nestjs/common';
import { CurrentUser } from '@nestjs/authentication';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';

import type { AuthenticatedUser } from '../../../common/auth/authenticated-user.js';
import { Roles } from '../../../common/auth/roles.decorator.js';
import { Role } from '../../../common/auth/roles.enum.js';
import type { AccountView } from '../application/account.view.js';
import { UpdateAccountStatusService } from '../application/update-account-status.service.js';
import { accountIdSchema } from './account.schemas.js';
import {
  blockAccountSchema,
  unblockAccountSchema,
  type BlockAccountBody,
  type UnblockAccountBody,
} from './account-status.schemas.js';
import { createRequestValidationPipe } from '../../../common/pipes/validation.pipe.js';

/**
 * Alias of `/v1/support/accounts/:id/block|unblock` under the user-oriented
 * resource name used by the web client. Both paths share one service so the
 * same locking and audit rules apply.
 */
@ApiTags('Support')
@ApiBearerAuth()
@Roles(Role.Support)
@Controller('v1/support/users')
@UsePipes(createRequestValidationPipe())
export class SupportUserStatusController {
  constructor(private readonly statuses: UpdateAccountStatusService) {}

  @ApiOperation({
    operationId: 'blockUser',
    summary: 'Block a user account',
  })
  @Post(':id/block')
  @HttpCode(200)
  block(
    @Param('id', { schema: accountIdSchema }) id: string,
    @Body({ schema: blockAccountSchema }) body: BlockAccountBody,
    @CurrentUser() support: AuthenticatedUser,
  ): Promise<AccountView> {
    return this.statuses.update({
      accountId: id,
      status: 'blocked',
      actorId: support.id,
      reason: body.reason,
    });
  }

  @ApiOperation({
    operationId: 'unblockUser',
    summary: 'Unblock a user account',
  })
  @Post(':id/unblock')
  @HttpCode(200)
  unblock(
    @Param('id', { schema: accountIdSchema }) id: string,
    @Body({ schema: unblockAccountSchema }) body: UnblockAccountBody,
    @CurrentUser() support: AuthenticatedUser,
  ): Promise<AccountView> {
    return this.statuses.update({
      accountId: id,
      status: 'active',
      actorId: support.id,
      ...(body.reason === undefined ? {} : { reason: body.reason }),
    });
  }
}
