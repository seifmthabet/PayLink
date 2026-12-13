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
import { ReconciliationReportService } from '../application/reconciliation-report.service.js';
import type { DailyReconciliationReport } from '../application/reconciliation-report.port.js';
import { businessDateSchema } from './reconciliation-report.schemas.js';

@ApiTags('Support')
@ApiBearerAuth()
@Roles(Role.Support)
@Controller('v1/support/reconciliation')
@UsePipes(new StandardSchemaValidationPipe())
export class SupportReconciliationController {
  constructor(private readonly reports: ReconciliationReportService) {}

  @ApiOperation({
    summary: 'Generate a read-only reconciliation report for a business date',
  })
  @Get('reports/:businessDate')
  getReport(
    @Param('businessDate', { schema: businessDateSchema })
    businessDate: string,
    @CurrentUser() _user: AuthenticatedUser,
  ): Promise<DailyReconciliationReport> {
    return this.reports.execute(businessDate);
  }
}
