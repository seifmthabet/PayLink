import {
  Body,
  Controller,
  Get,
  Inject,
  Param,
  Patch,
  Query,
  UsePipes,
} from '@nestjs/common';
import { CurrentUser } from '@nestjs/authentication';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import type { AuthenticatedUser } from '../../../common/auth/authenticated-user.js';
import { Roles } from '../../../common/auth/roles.decorator.js';
import { Role } from '../../../common/auth/roles.enum.js';
import { ReconciliationReportService } from '../application/reconciliation-report.service.js';
import type { DailyDifferenceReport } from '../domain/reconciliation-report.js';
import {
  toReconciliationItemPageResponse,
  toReconciliationItemResponse,
  type ReconciliationItemPageResponse,
  type ReconciliationItemResponse,
} from './reconciliation-report.mapper.js';
import {
  businessDateSchema,
  differenceIdSchema,
  listReconciliationItemsQuerySchema,
  normalizeQueryDifferenceType,
  updateReconciliationItemSchema,
  type ListReconciliationItemsQuery,
  type UpdateReconciliationItemBody,
} from './reconciliation-report.schemas.js';
import { createRequestValidationPipe } from '../../../common/pipes/validation.pipe.js';

@ApiTags('Support', 'Reconciliation')
@ApiBearerAuth()
@Roles(Role.Support)
@Controller('v1/support/reconciliation')
@UsePipes(createRequestValidationPipe())
export class SupportReconciliationController {
  constructor(
    @Inject(ReconciliationReportService)
    private readonly reports: ReconciliationReportService,
  ) {}

  @ApiOperation({
    operationId: 'getReconciliationReport',
    summary: 'Generate a read-only reconciliation difference report for a business date',
  })
  @Get('reports/:businessDate')
  getReport(
    @Param('businessDate', { schema: businessDateSchema })
    businessDate: string,
    @CurrentUser() _user: AuthenticatedUser,
  ): Promise<DailyDifferenceReport> {
    return this.reports.generateReport(businessDate);
  }

  @ApiOperation({
    operationId: 'getReconciliationItems',
    summary: 'List reconciliation differences for support review',
  })
  @Get('items')
  async listItems(
    @Query({ schema: listReconciliationItemsQuerySchema })
    query: ListReconciliationItemsQuery,
    @CurrentUser() _user: AuthenticatedUser,
  ): Promise<ReconciliationItemPageResponse> {
    const page = await this.reports.listDifferences({
      page: query.page,
      limit: query.limit,
      status: query.status,
      businessDate: query.businessDate,
      billerCode: query.billerCode,
      differenceType: query.differenceType
        ? normalizeQueryDifferenceType(query.differenceType)
        : undefined,
    });
    return toReconciliationItemPageResponse(page);
  }

  @ApiOperation({
    operationId: 'updateReconciliationItem',
    summary: 'Mark a reconciliation difference as reviewed or resolved',
  })
  @Patch('items/:id')
  async updateItem(
    @Param('id', { schema: differenceIdSchema }) id: string,
    @Body({ schema: updateReconciliationItemSchema })
    body: UpdateReconciliationItemBody,
    @CurrentUser() user: AuthenticatedUser,
  ): Promise<ReconciliationItemResponse> {
    const updated = await this.reports.reviewDifference({
      id,
      status: body.status,
      notes: body.notes,
      actorId: user.id,
    });
    return toReconciliationItemResponse(updated);
  }
}
