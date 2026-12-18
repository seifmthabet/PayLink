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
import { VerifyCustomerService } from '../application/verify-customer.service.js';
import type { AccountView } from '../application/account.view.js';
import {
  accountIdSchema,
  verificationSchema,
  type VerificationBody,
} from './account.schemas.js';
import { createRequestValidationPipe } from '../../../common/pipes/validation.pipe.js';

@ApiTags('Admin')
@ApiBearerAuth()
@Roles(Role.Admin)
@Controller('v1/admin/users')
@UsePipes(createRequestValidationPipe())
export class VerificationController {
  constructor(
    private readonly verifyCustomer: VerifyCustomerService,
  ) {}

  @ApiOperation({
    operationId: 'verifyCustomer',
    summary: 'Change customer verification level',
  })
  @Post(':id/verification')
  @HttpCode(200)
  verify(
    @Param('id', { schema: accountIdSchema }) id: string,
    @Body({ schema: verificationSchema }) body: VerificationBody,
    @CurrentUser() admin: AuthenticatedUser,
  ): Promise<AccountView> {
    return this.verifyCustomer.verify({
      accountId: id,
      level: body.level,
      actorId: admin.id,
      ...(body.reason !== undefined ? { reason: body.reason } : {}),
    });
  }
}
