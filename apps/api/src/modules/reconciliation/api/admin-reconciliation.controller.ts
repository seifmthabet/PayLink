import { randomUUID } from 'node:crypto';
import {
  Body,
  Controller,
  HttpCode,
  Post,
  UsePipes,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { z } from 'zod';

import type { AuthenticatedUser } from '../../../common/auth/authenticated-user.js';
import { CurrentUser } from '@nestjs/authentication';
import { Roles } from '../../../common/auth/roles.decorator.js';
import { Role } from '../../../common/auth/roles.enum.js';
import { ReconciliationRunPublisher } from '../application/reconciliation-run.publisher.js';
import { businessDateSchema } from './reconciliation-report.schemas.js';
import { createRequestValidationPipe } from '../../../common/pipes/validation.pipe.js';

export const runReconciliationSchema = z.strictObject({
  businessDate: businessDateSchema,
});
export type RunReconciliationBody = z.infer<typeof runReconciliationSchema>;

export type ReconciliationJobResponse = {
  readonly id: string;
  readonly businessDate: string;
  readonly status: 'queued';
  readonly createdAt: string;
  readonly itemsFound: number;
  readonly itemsFlagged: number;
  readonly completedAt: null;
  readonly errorMessage: null;
};

@ApiTags('Admin', 'Reconciliation')
@ApiBearerAuth()
@Roles(Role.Admin)
@Controller('v1/admin/reconciliation')
@UsePipes(createRequestValidationPipe())
export class AdminReconciliationController {
  constructor(private readonly runs: ReconciliationRunPublisher) {}

  @ApiOperation({
    operationId: 'runReconciliation',
    summary: 'Run reconciliation',
    description:
      'Publishes a reconciliation.run job to the RabbitMQ worker and returns 202 with the queued job.',
  })
  @Post('run')
  @HttpCode(202)
  async run(
    @Body({ schema: runReconciliationSchema }) body: RunReconciliationBody,
    @CurrentUser() admin: AuthenticatedUser,
  ): Promise<ReconciliationJobResponse> {
    await this.runs.publish(body.businessDate, admin.id);
    return {
      id: randomUUID(),
      businessDate: body.businessDate,
      status: 'queued',
      createdAt: new Date().toISOString(),
      itemsFound: 0,
      itemsFlagged: 0,
      completedAt: null,
      errorMessage: null,
    };
  }
}
