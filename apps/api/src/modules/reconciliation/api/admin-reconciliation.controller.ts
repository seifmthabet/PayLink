import {
  Body,
  Controller,
  HttpCode,
  HttpStatus,
  Post,
  StandardSchemaValidationPipe,
  UsePipes,
} from '@nestjs/common';
import { CurrentUser } from '@nestjs/authentication';
import {
  ApiAcceptedResponse,
  ApiBearerAuth,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';
import type { AuthenticatedUser } from '../../../common/auth/authenticated-user.js';
import { Roles } from '../../../common/auth/roles.decorator.js';
import { Role } from '../../../common/auth/roles.enum.js';
import { ReconciliationRunTriggerService } from '../application/reconciliation-run-trigger.service.js';
import {
  reconciliationRunRequestSchema,
  type ReconciliationRunRequest,
} from './reconciliation-report.schemas.js';

@ApiTags('Reconciliation')
@ApiBearerAuth()
@Roles(Role.Admin)
@Controller('v1/admin/reconciliation')
@UsePipes(new StandardSchemaValidationPipe())
export class AdminReconciliationController {
  constructor(private readonly triggers: ReconciliationRunTriggerService) {}

  @ApiOperation({ summary: 'Queue an administrative reconciliation run' })
  @ApiAcceptedResponse({ description: 'Reconciliation run accepted.' })
  @Post('run')
  @HttpCode(HttpStatus.ACCEPTED)
  run(
    @Body({ schema: reconciliationRunRequestSchema })
    body: ReconciliationRunRequest,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.triggers.trigger({
      businessDate: body.businessDate,
      initiatedBy: 'ADMIN',
      actorId: user.id,
    });
  }
}
