import {
  Inject,
  Injectable,
  Logger,
  type OnApplicationBootstrap,
  type OnApplicationShutdown,
} from '@nestjs/common';
import type { PaymentOutcome } from '@repo/contracts';
import { BillerOutcomeHandler } from '../../../payments/index.js';
import {
  CATALOG_QUERY_PORT,
  type CatalogQueryPort,
} from '../../../biller-catalog/index.js';
import {
  PAYMENT_QUERY_PORT,
  type PaymentQueryPort,
} from '../../../payments/index.js';
import {
  NETCO_BATCH_CLIENT,
  NETCO_BATCH_OPTIONS,
  NETCO_BATCH_STORE,
  type NetCoBatchClient,
  type NetCoBatchOptions,
  type NetCoBatchPoll,
  type NetCoBatchSubmission,
  type NetCoBatchStore,
  type NetCoPendingOutcome,
  NetCoResultMismatchError,
} from '../../application/netco-batch.port.js';
import { NETCO_CODE } from './netco.adapter.js';
import { parseNetCoResultCsv } from './netco-csv.js';
import { eligibleThroughDate } from './netco-time.js';

const SYSTEM_ACTOR = 'system:netco-batch';

@Injectable()
export class NetCoBatchWorker
  implements OnApplicationBootstrap, OnApplicationShutdown
{
  private readonly logger = new Logger(NetCoBatchWorker.name);
  private timer?: ReturnType<typeof setInterval>;
  private inFlightPromise?: Promise<void>;
  private stopped = false;

  constructor(
    @Inject(NETCO_BATCH_STORE) private readonly store: NetCoBatchStore,
    @Inject(NETCO_BATCH_CLIENT) private readonly client: NetCoBatchClient,
    @Inject(NETCO_BATCH_OPTIONS) private readonly options: NetCoBatchOptions,
    @Inject(PAYMENT_QUERY_PORT) private readonly payments: PaymentQueryPort,
    @Inject(CATALOG_QUERY_PORT) private readonly catalog: CatalogQueryPort,
    private readonly outcomes: BillerOutcomeHandler,
  ) {}

  onApplicationBootstrap(): void {
    this.stopped = false;
    this.timer = setInterval(() => {
      void this.tick();
    }, this.options.pollIntervalMs);
    this.timer.unref?.();
  }

  async onApplicationShutdown(): Promise<void> {
    this.stopped = true;
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = undefined;
    }
    await this.inFlightPromise;
  }

  async tick(): Promise<void> {
    if (this.inFlightPromise || this.stopped) return;

    this.inFlightPromise = this.runOnce()
      .then(() => undefined)
      .catch((error: unknown) => {
        this.logger.error(
          `NetCo batch sweep failed: ${errorMessage(error)}`,
          error instanceof Error ? error.stack : undefined,
        );
      })
      .finally(() => {
        this.inFlightPromise = undefined;
      });

    await this.inFlightPromise;
  }

  async runOnce(now = new Date()): Promise<void> {
    if (this.stopped) return;

    const batch = await this.store.claimBatch(
      eligibleThroughDate(now, this.options),
      now,
      this.options.leaseMs,
    );
    if (batch) await this.submitBatch(batch, now);

    if (this.stopped) return;
    const due = await this.store.claimDueBatch(now, this.options.leaseMs);
    if (due) await this.pollBatch(due, now);

    if (this.stopped) return;
    await this.applyPendingOutcomes();
  }

  private async submitBatch(
    batch: NetCoBatchSubmission,
    now: Date,
  ): Promise<void> {
    const result = await this.client.upload(batch);
    if (result.kind === 'ACCEPTED') {
      await this.store.markBatchSubmitted(
        batch.id,
        result.batchReference,
        new Date(now.getTime() + this.options.pollIntervalMs),
      );
      return;
    }

    if (result.kind === 'REJECTED') {
      await this.store.rejectBatch(batch.id, 'BATCH_REJECTED', result.message);
      this.logger.error(`NetCo rejected batch ${batch.id}: ${result.message}`);
      return;
    }

    await this.store.retryBatch(
      batch.id,
      result.message,
      new Date(now.getTime() + retryDelay(this.options, batch.attempt)),
    );
    this.logger.warn(
      `NetCo batch ${batch.id} will be retried: ${result.message}`,
    );
  }

  private async pollBatch(batch: NetCoBatchPoll, now: Date): Promise<void> {
    const result = await this.client.fetchResult(batch.batchReference);
    if (result.kind === 'PROCESSING') {
      await this.store.rescheduleBatchPoll(
        batch.id,
        new Date(now.getTime() + this.options.pollIntervalMs),
      );
      return;
    }
    if (result.kind === 'MISSING') {
      const message = `NetCo batch ${batch.batchReference} was not found`;
      await this.store.retryBatch(
        batch.id,
        message,
        new Date(now.getTime() + retryDelay(this.options, batch.attempt)),
      );
      this.logger.warn(`${message}; the original CSV will be resubmitted`);
      return;
    }
    if (result.kind === 'UNKNOWN') {
      await this.store.rescheduleBatchPoll(
        batch.id,
        new Date(now.getTime() + retryDelay(this.options, batch.attempt)),
      );
      this.logger.warn(
        `NetCo result for batch ${batch.batchReference} is unavailable: ${result.message}`,
      );
      return;
    }

    let rows;
    try {
      rows = parseNetCoResultCsv(result.content);
    } catch (error) {
      const message = errorMessage(error);
      await this.store.markBatchResultInvalid(batch.id, message);
      this.logger.error(
        `NetCo returned an invalid result for batch ${batch.batchReference}: ${message}`,
      );
      return;
    }
    try {
      await this.store.completeBatch(batch.id, rows);
    } catch (error) {
      if (!(error instanceof NetCoResultMismatchError)) throw error;
      await this.store.markBatchResultInvalid(batch.id, error.message);
      this.logger.error(
        `NetCo returned an incomplete result for batch ${batch.batchReference}`,
      );
    }
  }

  private async applyPendingOutcomes(): Promise<void> {
    const pending = await this.store.listPendingOutcomes(100);
    for (const result of pending) {
      if (this.stopped) return;
      await this.applyOutcome(result);
    }
  }

  private async applyOutcome(result: NetCoPendingOutcome): Promise<void> {
    const payment = await this.payments.findByReference(result.reference, {
      role: 'support',
    });
    if (!payment) {
      this.logger.warn(
        `NetCo result ${result.reference} is waiting for its PayLink payment`,
      );
      return;
    }

    const biller = await this.catalog.findBillerById(payment.billerId);
    if (
      biller?.code !== NETCO_CODE ||
      payment.billAccountRef !== result.account ||
      payment.amount !== result.amount
    ) {
      this.logger.error(
        `NetCo result ${result.reference} does not match the stored payment`,
      );
      return;
    }

    const expectedStatus = result.status === 'PAID' ? 'COMPLETED' : 'FAILED';
    if (payment.status !== 'SENT_TO_BILLER' && payment.status !== 'UNKNOWN') {
      if (payment.status === expectedStatus) {
        await this.store.markOutcomeApplied(result.reference);
        return;
      }
      this.logger.error(
        `NetCo result ${result.reference} conflicts with payment status ${payment.status}`,
      );
      return;
    }

    const outcome: PaymentOutcome = {
      paymentId: payment.id,
      reference: payment.reference,
      status: expectedStatus,
      ...(result.status === 'REFUSED'
        ? { reason: refusalMessage(result.errorCode) }
        : {}),
      source: 'RECONCILIATION',
      actorId: SYSTEM_ACTOR,
      metadata: {
        billerId: payment.billerId,
        billAmount: result.amount,
        ...(result.billerReference
          ? { billerReference: result.billerReference }
          : {}),
      },
    };

    const applied = await this.outcomes.applyBillerOutcome(outcome);
    if (applied.disposition === 'REJECTED') {
      this.logger.error(
        `Could not apply NetCo result ${result.reference}: ${applied.reason}`,
      );
      return;
    }
    await this.store.markOutcomeApplied(result.reference);
  }
}

function retryDelay(options: NetCoBatchOptions, attempt: number): number {
  return Math.min(
    options.retryDelayMs * 2 ** Math.max(attempt - 1, 0),
    options.maxRetryDelayMs,
  );
}

function refusalMessage(errorCode: string): string {
  switch (errorCode) {
    case 'ACCOUNT_NOT_FOUND':
      return 'NetCo does not recognise this account';
    case 'INVALID_AMOUNT':
      return 'NetCo does not accept this amount';
    default:
      return 'NetCo rejected the payment';
  }
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
