import {
  Inject,
  Injectable,
  Logger,
  type OnApplicationBootstrap,
  type OnApplicationShutdown,
} from '@nestjs/common';
import { SchedulerRegistry } from '@nestjs/schedule';
import { CronJob } from 'cron';
import type { Clock } from '@repo/shared-kernel';
import { SETTLEMENT_INGESTION_OPTIONS } from '../application/settlement-file.port.js';
import type { SettlementIngestionOptions } from '../application/settlement-file.port.js';
import { RECONCILIATION_CLOCK } from '../application/reconciliation-run.port.js';
import { ReconciliationRunTriggerService } from '../application/reconciliation-run-trigger.service.js';
import { previousBusinessDate } from '../domain/business-date.js';

const NIGHTLY_RECONCILIATION_JOB = 'reconciliation-nightly-run';

@Injectable()
export class NightlyReconciliationCron
  implements OnApplicationBootstrap, OnApplicationShutdown
{
  private readonly logger = new Logger(NightlyReconciliationCron.name);
  private registered = false;

  constructor(
    private readonly scheduler: SchedulerRegistry,
    private readonly triggers: ReconciliationRunTriggerService,
    @Inject(SETTLEMENT_INGESTION_OPTIONS)
    private readonly options: SettlementIngestionOptions,
    @Inject(RECONCILIATION_CLOCK) private readonly clock: Clock,
  ) {}

  onApplicationBootstrap(): void {
    const job = new CronJob(
      '0 1 * * *',
      () => {
        void this.runOnce().catch((error: unknown) => {
          this.logger.error(
            `Nightly reconciliation trigger failed: ${errorMessage(error)}`,
            error instanceof Error ? error.stack : undefined,
          );
        });
      },
      null,
      false,
      this.options.timeZone,
    );
    this.scheduler.addCronJob(NIGHTLY_RECONCILIATION_JOB, job);
    this.registered = true;
    job.start();
  }

  onApplicationShutdown(): void {
    if (!this.registered) return;
    if (this.scheduler.doesExist('cron', NIGHTLY_RECONCILIATION_JOB)) {
      this.scheduler.deleteCronJob(NIGHTLY_RECONCILIATION_JOB);
    }
    this.registered = false;
  }

  async runOnce(): Promise<void> {
    await this.triggers.trigger({
      businessDate: previousBusinessDate(
        this.clock.now(),
        this.options.timeZone,
      ),
      initiatedBy: 'SCHEDULED',
    });
  }
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
