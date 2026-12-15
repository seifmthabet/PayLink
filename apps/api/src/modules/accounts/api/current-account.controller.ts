import { Controller, Get } from '@nestjs/common';
import { Can } from '@nestjs/authorization';
import { CurrentUser } from '@nestjs/authentication';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import type { AuthenticatedUser } from '../../../common/auth/authenticated-user.js';
import { GetCurrentAccountService } from '../application/get-current-account.service.js';
import type { CurrentAccountResult } from '../application/get-current-account.service.js';

/**
 * `GET /v1/auth/me` proves the bearer token resolves to a live account and
 * that the temporary limits provider is wired.
 */
@ApiTags('Authentication')
@ApiBearerAuth()
@Can.Anyone()
@Controller('v1/auth')
export class CurrentAccountController {
  constructor(
    private readonly getCurrentAccount: GetCurrentAccountService,
  ) {}

  @ApiOperation({
    operationId: 'getCurrentAccount',
    summary: 'Get the current account and its limits',
  })
  @Get('me')
  me(@CurrentUser() user: AuthenticatedUser): Promise<CurrentAccountResult> {
    return this.getCurrentAccount.getCurrent(user.id);
  }
}
